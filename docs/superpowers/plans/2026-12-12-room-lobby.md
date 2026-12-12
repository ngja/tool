# 열린 방 목록(로비)과 방 닫기 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 함께하는 게임 4종의 게임 페이지에 열린 방 목록(참여, 내 방은 진행자로 열기·닫기)을 보여 주고, 진행자가 목록 공개를 켜고 끄며 방을 닫을 수 있게 한다.

**Architecture:** 마이그레이션 0017이 `party_rooms` 에 `listed`/`closed_at`/`last_active_at` 을 더하고, `_party_bump` 가 활동 시각을 갱신하며, `_party_room_by_code` 와 `party_answers` 트리거가 닫힌 방을 막는다. 새 RPC `party_list_rooms`(anon 허용)·`party_close_room`. 화면은 공용 `OnlineCard` 의 목록과 진행자 화면 세 묶음의 스위치·닫기, 참가자·전광판·진행자의 `room_closed` 처리.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind v4, shadcn, Supabase(Postgres plpgsql, Realtime), Vitest

**Spec:** `docs/superpowers/specs/2026-12-12-room-lobby-design.md`

## Global Constraints

- 변경은 새 마이그레이션 `supabase/migrations/20261212000017_party_lobby.sql` 로만. 0010–0016 은 고치지 않는다.
- 목록 응답에는 `code`, `participant_count`, `max_participants`, `round_number`, `playing`, `created_at`, `last_active_at`, `mine`, `listed` 만. 비밀값·문제·답·참가자 이름 없음.
- 목록 기준: 닫히지 않음, `last_active_at > now() - interval '2 hours'`, 그리고 (`listed` 또는 내 방). 내 방 먼저, 그다음 `last_active_at desc`, 최대 30개.
- 마이그레이션 시점에 이미 있던 방은 `listed = false`, 새 방은 `true`.
- 게임 페이지 목록 조회는 익명 로그인을 하지 않는다(진행자 세션이 이미 있을 때만 그 세션 사용).
- 오류 코드 `room_closed`, 문구 "방이 닫혔어요".
- 한국어 UI, shadcn, 새 lint 오류 없음. 작업 중 커밋 없음(사용자가 요청할 때만).
- `tests/party/` 와 `npm run db:push` 는 운영 Supabase. `db:push` 는 사용자 승인 뒤.

## Review Focus

1. 닫는 순간 진행 중이던 판: 참가자가 이미 열어 둔 제출 화면에서 제출하면 거부되고 "방이 닫혔어요"로 바뀐다(라운드 id 경로).
2. 진행자가 두 기기(진행자 화면 + 게임 페이지 목록)에서 거의 동시에 닫기: 두 번째도 오류 없이 끝난다.
3. 탭이 오래 숨겨졌다 돌아옴: 목록 폴링이 숨김 동안 멈추고, 돌아오면 바로 새로 불러온다.
4. 진행자 세션이 없는 브라우저(처음 온 사람): 목록 조회가 익명 사용자를 만들지 않고, "내 방"이 없다.
5. 같은 브라우저에서 참가자로도 들어간 방: 참가자 세션은 "내 방" 판정에 쓰이지 않는다(진행자 세션만).

---

### Task 1: 클라이언트 타입·오류 코드·API·목록 표시 함수

**Files:**
- Modify: `lib/game/party/types.ts`, `lib/game/party/api.ts`, `lib/game/party/logic.ts`, `lib/game/party/logic.test.ts`
- Create: `lib/game/party/lobby.ts`, `lib/game/party/lobby.test.ts`

**Interfaces:**
- Produces:
  - `PartyErrorCode` 에 `"room_closed"`; `KNOWN_CODES`·`MESSAGES`(`"방이 닫혔어요"`)·`FATAL_CODES` 에 추가
  - `PartyEventKind` 에 `"closed"`
  - `PartySettings` 에 `listed: boolean`
  - `type PartyLobbyRoom = { code: string; participant_count: number; max_participants: number; round_number: number | null; playing: boolean; created_at: string; last_active_at: string; mine: boolean; listed: boolean }`
  - `partyApi(role)` 에 `closeRoom(code: string): Promise<void>` (`party_close_room`), `updateSettings` 인자에 `listed?: boolean` → `p_listed`
  - `listPartyRooms(game: PartyGameId): Promise<PartyLobbyRoom[]>` (api.ts, `partyApi` 밖): `getSupabase("host")` 의 세션이 있으면 그대로, 없으면 로그인 없이(anon) `party_list_rooms` 호출. `ensureSession` 을 부르지 않는다.
  - `lobbyStatus(room: PartyLobbyRoom): string` → `"대기 중"` | `"{n}번째 판 진행 중"` | `"{n}번째 판 끝"`; `formatAgo(iso: string, now: number): string` → `"방금"`(1분 미만) | `"{m}분 전"` | `"{h}시간 전"`

- [ ] **Step 1: 실패하는 테스트** `lib/game/party/lobby.test.ts`

```ts
const room = (o: Partial<PartyLobbyRoom>): PartyLobbyRoom => ({ code: "ABCDEF", participant_count: 0, max_participants: 50, round_number: null, playing: false, created_at: "2026-12-12T00:00:00Z", last_active_at: "2026-12-12T00:00:00Z", mine: false, listed: true, ...o })
it("상태", () => {
  expect(lobbyStatus(room({}))).toBe("대기 중")
  expect(lobbyStatus(room({ round_number: 2, playing: true }))).toBe("2번째 판 진행 중")
  expect(lobbyStatus(room({ round_number: 3, playing: false }))).toBe("3번째 판 끝")
})
it.each([[30_000, "방금"], [60_000, "1분 전"], [59 * 60_000, "59분 전"], [60 * 60_000, "1시간 전"], [-5_000, "방금"]])("%i ms 전 → %s", (ago, text) => {
  const now = Date.parse("2026-12-12T03:00:00Z")
  expect(formatAgo(new Date(now - ago).toISOString(), now)).toBe(text)
})
```
  그리고 `logic.test.ts` 에 `expect(isFatalPartyError("room_closed")).toBe(true)`.
- [ ] **Step 2: 실패 확인** — `npx vitest run lib/game/party` → FAIL (lobby 모듈 없음, room_closed 아님)
- [ ] **Step 3: 구현** (위 Interfaces 그대로)
- [ ] **Step 4: 통과 확인** — `npx vitest run lib/game/party` → PASS, `npx tsc --noEmit -p .` → 오류 없음(`PartySettings.listed` 추가로 깨지는 곳이 있으면 이 태스크에서 맞춘다)

### Task 2: 마이그레이션 0017과 통합 테스트

**Files:**
- Create: `supabase/migrations/20261212000017_party_lobby.sql`, `tests/party/lobby.test.ts`

**Interfaces:**
- Consumes: 0010 의 `_party_room_by_code`, `_party_bump`, `_party_notify`, `party_update_settings(text, boolean, int)`, `party_kick`; 0016 의 `party_get_room_view`
- Produces: `party_list_rooms(p_game text) returns jsonb`(배열), `party_close_room(p_code text) returns void`, `party_update_settings(p_code text, p_show_puzzle boolean default null, p_time_limit int default null, p_listed boolean default null)`, 오류 `room_closed`, 알림 kind `closed`, room view `room.settings.listed`

- [ ] **Step 1: 실패하는 통합 테스트** `tests/party/lobby.test.ts` (`party.test.ts` 의 `setup` 패턴, 게임 `rect`, 방마다 새 방장):
  - **목록 기본:** 새 방 A(참가자 2명)를 만들면 다른 사람(새 익명 클라이언트) 목록 `party_list_rooms('rect')` 에 A 가 있고 `{ participant_count: 2, round_number: null, playing: false, mine: false, listed: true }`; 항목 키가 정확히 Global Constraints 의 9개(`Object.keys(...).sort()`).
  - **로그인 없이:** `createClient(url, key)` 로 세션 없이 부른 목록에도 A 가 있고 `mine` false.
  - **다른 게임:** `party_list_rooms('cube')` 에 A 없음.
  - **비공개:** A 방장이 `party_update_settings({ p_code, p_listed: false })` → 다른 사람 목록에서 빠지고, 방장 목록엔 `{ mine: true, listed: false }` 로 있음; room view `room.settings.listed` false. 기존 인자만 주는 호출(`p_show_puzzle` 만)도 계속 된다.
  - **진행 상태:** 문제 열기 → 목록 `{ round_number: 1, playing: true }`; 공개 → `playing: false`.
  - **닫기:** 참가자가 `party_close_room` → `not_host`. 방장이 닫기 → 목록에서 빠짐(방장 목록 포함). 다시 닫기 → 성공. 닫은 뒤: `party_get_my_view`/`party_get_room_view`/`party_join_room`/`party_open_round`/`party_reveal` → `room_closed`; 열려 있던 라운드에 `party_submit_answer` → `room_closed`; `party_kick` → `room_closed`.
  - **2시간:** 원격 DB 시계를 바꿀 수 없으므로 이 조건은 SQL 리뷰로 확인한다(테스트 없음, Ruling 으로 기록).
- [ ] **Step 2: 실패 확인** — `npx vitest run tests/party/lobby` → FAIL (`party_list_rooms` 없음)
- [ ] **Step 3: 마이그레이션 작성**
  - `alter table party_rooms add column listed boolean not null default false, add column closed_at timestamptz, add column last_active_at timestamptz;` → 기존 방 `last_active_at = greatest(created_at, 최근 라운드 opened_at)` → `last_active_at set default now(), set not null` → `listed set default true`(기존 방은 false 로 남는다).
  - 부분 인덱스 `on party_rooms (game, last_active_at desc) where closed_at is null`.
  - `_party_bump`: `set state_version = state_version + 1, last_active_at = now()`.
  - `_party_room_by_code`: 찾은 방의 `closed_at is not null` 이면 `room_closed`.
  - `party_answers` BEFORE INSERT OR UPDATE 트리거 `_party_answers_room_open()`: 라운드의 방이 닫혔으면 `raise exception using message = 'room_closed'`. (제출 RPC 두 개를 다시 쓰지 않고 라운드 id 경로를 막는다.)
  - `party_kick`: 0010 본문 + 방이 닫혔으면 `room_closed`.
  - `party_update_settings`: `drop function party_update_settings(text, boolean, int)` 후 `p_listed` 를 더해 다시 만들고(0010 본문 + `listed = coalesce(p_listed, listed)`), `grant execute ... to authenticated`.
  - `party_get_room_view`: 0016 본문 + `settings` 에 `'listed', r.listed`.
  - `party_close_room(p_code)`: 자체 조회(`_party_room_by_code` 아님, 없으면 `room_not_found`), 방장 아니면 `not_host`, 이미 닫혔으면 return, 아니면 `closed_at = now()`, `_party_bump`, `_party_notify(id, 'closed')`. grant to authenticated.
  - `party_list_rooms(p_game)`: stable security definer, Global Constraints 의 기준·정렬·항목, `mine = (host_uid = auth.uid())`(`auth.uid()` 가 null 이면 false). grant to anon, authenticated.
  - 새 내부 함수는 `revoke all ... from public, anon, authenticated`.
- [ ] **Step 4:** GREEN 은 Task 5 에서 원격 적용 뒤 확인한다.

### Task 3: 게임 페이지 열린 방 목록

**Files:**
- Modify: `app/game/_party/online-card.tsx`
- Create: `app/game/_party/room-lobby.tsx`

**Interfaces:**
- Consumes: `listPartyRooms`, `partyApi("host").closeRoom`, `lobbyStatus`, `formatAgo`, `PartyLobbyRoom` (Task 1)
- Produces: `RoomLobby({ game: PartyGameId; basePath: string })`

- [ ] **Step 1:** `room-lobby.tsx`: 마운트 시 불러오고 5초마다(`document.visibilityState === "hidden"` 이면 건너뜀, `visibilitychange` 로 돌아오면 바로 한 번). 줄: 코드(mono), `lobbyStatus`, `{n}명` 또는 `가득 참`, `formatAgo(last_active_at)`; 일반 방 [참여] → `{basePath}/{code}`(가득 차면 비활성); 내 방은 "내 방" 배지, 비공개면 "비공개" 배지, [진행자로 열기] → `{basePath}/{code}/host`, [닫기] → shadcn Dialog 확인 → `closeRoom` → 목록 새로 고침. 비었으면 "열린 방이 없어요. 방을 만들어 보세요". 불러오기 실패는 목록 아래 작은 안내(다음 주기에 다시).
- [ ] **Step 2:** `OnlineCard` 의 참여 폼 아래에 `<RoomLobby game={game} basePath={basePath} />`.
- [ ] **Step 3: 확인** — `npx tsc --noEmit -p .`, `npx eslint app/game lib/game` → 오류 없음

### Task 4: 진행자 스위치·닫기, 닫힌 방 처리

**Files:**
- Modify: `app/game/_party/host-room.tsx`, `app/game/flags/_components/flag-host-room.tsx`, `app/game/memory-poker/_components/poker-host-room.tsx`, `app/game/_party/participant-room.tsx`, `app/game/flags/_components/flag-participant-room.tsx`, `app/game/memory-poker/_components/poker-participant-room.tsx`, 각 display room(세 묶음, 오류 문구만 확인)

- [ ] **Step 1: 진행자** — 방 설정 카드에 "열린 방 목록에 공개" Switch(`settings.listed`, `updateSettings(code, { listed })`, 설명: 켜면 게임 페이지 목록에 보여요 / 끄면 코드나 QR로만 들어와요), 그리고 "방 닫기" 버튼(destructive outline) → Dialog 확인 → `closeRoom(code)` → `router.push(basePath)`.
- [ ] **Step 2: 참가자** — 세 화면의 `=== "room_not_found"` 판정을 `isFatalPartyError` 와 같은 기준(`room_not_found` 또는 `room_closed`)으로 바꿔 `room_closed` 면 다시 시도하지 않고 안내 + 게임 페이지 버튼.
- [ ] **Step 3: 진행자·전광판** — `FATAL_CODES` 에 들어가 이미 메시지 화면으로 간다; 문구가 "방이 닫혔어요"로 나오는지 확인.
- [ ] **Step 4: 확인** — `npx tsc --noEmit -p .`, `npx eslint app/game lib/game` → 오류 없음, `npm run build` → 성공

### Task 5: 원격 적용, 통합 테스트, 문서

**Files:**
- Modify: `CLAUDE.md`

- [ ] **Step 1:** `npm run db:push -- --yes` (사용자 승인) → `Applying migration 20261212000017_party_lobby.sql` / `Finished supabase db push.`
- [ ] **Step 2:** `npx vitest run tests/party` → 기존 18개 + lobby 모두 PASS
- [ ] **Step 3:** CLAUDE.md 공용 인프라 절에 로비(`RoomLobby`, `party_list_rooms`, 2시간, `listed`, 기존 방 비공개), 닫기(`party_close_room`, `room_closed`, 트리거), 마이그레이션 `…0017` 한 줄.
- [ ] **Step 4:** `npx vitest run lib`, `npx eslint app/game lib/game tests/party`, `npm run build` → 모두 통과
