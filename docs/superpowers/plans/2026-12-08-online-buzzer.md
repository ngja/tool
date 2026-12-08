# 온라인 부저 (1단계) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Supabase(무료 플랜) 위에 진행자, 전광판, 참여자 세 화면으로 구성된 실시간 온라인 부저를 `/collaboration/buzzer` 에 만든다.

**Architecture:**
- 모든 쓰기와 판정은 Postgres 함수(RPC, `security definer`)가 한다. 테이블은 RLS로 직접 접근을 막는다.
- 참여자에게는 비공개 Broadcast 채널로 "상태가 바뀌었다"는 신호만 보낸다. 실제 내용은 각자 `get_my_view` 로 읽는다. 그래서 공개 범위 설정은 서버가 지킨다.
- 진행자와 전광판은 `get_room_view` 를 짧은 주기로 조회(폴링)한다. Realtime 메시지 상한을 피하기 위해서다.
- 각 기기는 Supabase 익명 로그인으로 uid를 받는다.

**Tech Stack:** Next.js 16 App Router, React 19.3, TypeScript, Tailwind v4, shadcn/ui, `@supabase/supabase-js`, Supabase CLI(`supabase` npm), `qrcode.react`, Vitest

**Spec:** `docs/superpowers/specs/2026-12-08-online-buzzer-design.md`

## Global Constraints

- 모든 페이지는 `"use client"` 를 쓴다. UI 문구는 한국어로 쓴다. 컴포넌트는 shadcn/ui(new-york)를 쓰고, 없으면 `npx shadcn@latest add <name>` 으로 추가한다.
- 순서 판정과 패널티는 **DB 서버 시각**(`clock_timestamp()` / `now()`)만 쓴다. 클라이언트 시각을 서버에 보내지 않는다.
- 테이블에 대한 anon/authenticated 직접 select/insert/update/delete 권한은 없다. 읽기와 쓰기는 모두 RPC로 한다.
- 참여자 전원에게 가는 Broadcast는 라운드당 몇 건으로 제한한다. 부저 기록 한 건마다 Broadcast를 보내지 않는다. Presence는 쓰지 않는다.
- 방당 참여자 상한의 기본값은 50(`app_config.max_participants_per_room`)이다. 진행자는 이 값 이하로만 설정할 수 있다.
- 설정 기본값:
  - `display_mode='full_order'`
  - `send_results_to_participants=true`
  - `scoring_enabled=true`
  - `pass_on_wrong=true`
  - `penalty_enabled=false`
  - `penalty_seconds=10`(허용 범위 5~300)
- 방 코드는 6자리이고 알파벳 `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` 에서 고른다(0/O/1/I 제외).
- 참여자 이름은 앞뒤 공백을 제거한 뒤 1~20자여야 한다. 같은 방 안에서 중복될 수 없다.
- 환경 변수: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`(`.env.local`, 커밋 금지)
- 새 페이지는 사이드바, 대시보드(`app/page.tsx`), 도구 검색(`components/search-dialog.tsx`), README, CLAUDE.md에 반영한다.
- 커밋은 각 태스크 끝에서 로컬로만 한다. push는 사용자가 요청할 때만 한다.
- 오류 코드(SQL `raise exception using message = '<code>'`):
  - `room_not_found`, `not_host`, `invalid_secret`, `invalid_key`, `invalid_name`, `name_taken`, `room_full`, `kicked`, `not_participant`, `invalid_settings`, `buzz_not_found`

## Review Focus

1. **휴대폰 화면이 꺼지거나 탭이 백그라운드로 갔다가 돌아올 때**: 채널이 다시 연결되고, `get_my_view` 로 현재 라운드 상태(열림/잠김/패널티)가 바로 맞춰져야 한다. → 구현은 Task 6 `useRoomEvents`·Task 8, 확인은 Task 9 Step 4
2. **부저를 빠르게 연타하거나 두 손가락으로 동시에 누를 때**: RPC 호출은 한 번만 나가야 하고 오류 문구가 뜨면 안 된다. → Task 6 `createSingleFlight` 테스트
3. **진행자가 새로고침하거나 노트북을 바꿀 때**: 순서, 판정, 점수, 차례가 모두 서버에서 복원되어야 한다(메모리에만 있는 상태가 없어야 함). → Task 9 Step 5
4. **이상한 이름**(공백만, 21자 이상, 이모지): 공백만이거나 21자 이상이면 `invalid_name` 으로 거부하고, 이모지 이름은 허용해야 한다. → Task 2 테스트
5. **방 코드 입력 형식**(소문자, 공백 포함, 전체 URL 붙여넣기): 정상 코드로 인식해야 한다. → Task 6 `normalizeRoomCode` 테스트

---

## File Structure

| 경로 | 책임 |
|---|---|
| `supabase/config.toml` | `supabase init` 생성물 |
| `supabase/migrations/20261208000001_buzzer_schema.sql` | 테이블, RLS, 방/참여 RPC |
| `supabase/migrations/20261208000002_buzzer_rounds.sql` | 라운드 전이, `buzz`, 조회 RPC |
| `supabase/migrations/20261208000003_buzzer_judge.sql` | 판정, 점수, 패널티, 설정, 내보내기 RPC |
| `supabase/migrations/20261208000004_buzzer_realtime.sql` | Broadcast 전송, `realtime.messages` RLS |
| `lib/supabase/client.ts` | 역할별 브라우저 클라이언트, 익명 세션 보장(2단계에서 재사용) |
| `lib/buzzer/types.ts` | RPC 입출력 타입 |
| `lib/buzzer/api.ts` | 타입 있는 RPC 래퍼, 오류 코드 → 한국어 문구 |
| `lib/buzzer/logic.ts` (+ `logic.test.ts`) | 순수 함수(코드 정규화, 표시 필터, 시간 포맷, 폴링 주기, 중복 실행 방지) |
| `lib/buzzer/hooks.ts` | `useRoomEvents`, `usePolling`, `useCountdown`, `useWakeLock` |
| `app/collaboration/buzzer/page.tsx` | 로비 |
| `app/collaboration/buzzer/[code]/page.tsx` | 참여자 |
| `app/collaboration/buzzer/[code]/host/page.tsx` | 진행자 |
| `app/collaboration/buzzer/[code]/display/page.tsx` | 전광판 |
| `app/collaboration/buzzer/_components/*.tsx` | `name-dialog`, `join-qr`, `buzz-list`, `scoreboard`, `host-settings` |
| `tests/buzzer/helpers.ts`, `tests/buzzer/*.test.ts` | 원격 Supabase 대상 통합 테스트 |
| `vitest.config.ts` | Vitest 설정(`.env.local` 로드, `@` alias) |

---

### Task 1: Supabase 연결과 테스트 기반

**Files:**
- Create: `supabase/config.toml`, `lib/supabase/client.ts`, `vitest.config.ts`, `tests/buzzer/helpers.ts`, `tests/buzzer/session.test.ts`
- Modify: `package.json`(의존성, 스크립트), `.gitignore`(`supabase/.temp`)

**Interfaces:**
- Produces:
  - `type BuzzerRole = 'host' | 'display' | 'participant'`
  - `getSupabase(role: BuzzerRole): SupabaseClient`
    - 브라우저 싱글턴이다. `auth.storageKey = \`buzzer-${role}${slot ? '-' + slot : ''}\`` 로 역할마다 세션을 분리한다.
    - `slot` 은 `NODE_ENV !== 'production'` 일 때만 URL `?debugIdentity=<slot>` 에서 읽는다. 한 브라우저에서 참여자 여러 명을 검증하기 위한 것이다.
  - `ensureSession(client: SupabaseClient): Promise<string>`: 세션이 없으면 `signInAnonymously()` 를 하고 uid를 반환한다.
  - 테스트 헬퍼:
    - `newAnonClient(): Promise<{ client: SupabaseClient; uid: string }>`(Node, `persistSession:false`)
    - `rpc<T>(client, fn: string, args?: object): Promise<T>`: 오류가 나면 `Error(error.message)` 를 throw

- [ ] **Step 1: 설치.**
  - `npm i @supabase/supabase-js qrcode.react`
  - `npm i -D supabase vitest`
  - 스크립트 추가: `"test": "vitest run"`, `"test:unit": "vitest run lib"`, `"db:push": "supabase db push"`
- [ ] **Step 2: `npx supabase init` 실행.** `supabase/config.toml` 생성을 확인한다.
- [ ] **Step 3: 사용자에게 넘기기(작업을 멈추고 아래를 요청).**
  1. 사용할 Supabase 프로젝트 준비(없으면 새로 생성)
  2. `! npx supabase login` 과 `! npx supabase link --project-ref <ref>` 실행
  3. 대시보드 → Authentication → Sign In / Providers → **Allow anonymous sign-ins** 켜기
  4. 대시보드 → Authentication → Rate Limits → **anonymous users 시간당 한도를 500** 으로 올리기
  5. `.env.local` 에 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` 추가(대시보드 → Project Settings → API Keys)
- [ ] **Step 4: 실패하는 테스트 작성.** `tests/buzzer/session.test.ts`

```ts
test('익명 로그인으로 서로 다른 uid를 받는다', async () => {
  const a = await newAnonClient(); const b = await newAnonClient();
  expect(a.uid).toMatch(/^[0-9a-f-]{36}$/); expect(a.uid).not.toBe(b.uid);
});
```

- [ ] **Step 5: `npx vitest run tests/buzzer/session.test.ts`** → helpers가 없으므로 FAIL
- [ ] **Step 6: 구현.**
  - `vitest.config.ts`: `loadEnv(mode, process.cwd(), '')` 로 `process.env` 를 채운다. `@` alias는 저장소 루트. `testTimeout: 20000`, `fileParallelism: false`.
  - `tests/buzzer/helpers.ts`, `lib/supabase/client.ts` 를 구현한다.
- [ ] **Step 7: 같은 명령으로 PASS 확인.** `npm run build` 성공을 확인한다.
- [ ] **Step 8: 커밋.** `git commit -m "부저: Supabase 클라이언트와 테스트 기반 추가"`

### Task 2: 스키마와 방·참여 RPC

**Files:**
- Create: `supabase/migrations/20261208000001_buzzer_schema.sql`, `tests/buzzer/rooms.test.ts`

**Interfaces:**
- Produces(테이블): 스펙 5.2절 그대로 만들고, 아래 컬럼을 확정한다.
  - `rooms.settings`: 개별 컬럼으로 둔다. `display_mode text`, `send_results_to_participants bool`, `scoring_enabled bool`, `pass_on_wrong bool`, `penalty_enabled bool`, `penalty_seconds int`, `max_participants int`, `state_version int default 0`
  - `rounds.status` 는 check(`locked`|`open`|`closed`)를 건다.
  - `participants.penalty_until timestamptz`, `participants.kicked bool default false`
  - `buzzes.result` 는 check(`correct`|`wrong`) 또는 null이다.
  - `app_config(key text primary key, value jsonb)`. 시드: `('max_participants_per_room', '50')`
- Produces(RPC):
  - `create_room() returns table(code text, host_secret text, display_key text)`: 첫 라운드(number 1, locked)를 만들고 호출자를 `host_uid` 로 둔다.
  - `claim_host(p_code text, p_secret text) returns void`
  - `get_host_links(p_code text) returns table(host_secret text, display_key text)`
  - `register_display(p_code text, p_key text) returns void`
  - `join_room(p_code text, p_name text) returns table(participant_id uuid, name text)`: 같은 uid가 다시 호출하면 기존 행을 반환한다(이름 변경 없음).
  - 내부 헬퍼(외부 실행 권한 없음): `_room_by_code(p_code) returns rooms`, `_require_host(p_room_id uuid)`, `_bump(p_room_id uuid)`(`state_version` +1)

- [ ] **Step 1: 실패하는 테스트 작성.** `tests/buzzer/rooms.test.ts`

```ts
test('create_room: 6자리 코드와 키를 반환하고 만든 사람이 진행자다', ...)
  // code matches /^[A-HJ-NP-Z2-9]{6}$/, host_secret/display_key 길이 >= 32
  // 같은 클라이언트의 get_host_links 결과 == create_room 의 키
test('참여자는 get_host_links 를 호출할 수 없다') // rejects 'not_host'
test('claim_host: 키가 맞으면 진행자가 넘어가고 이전 진행자는 권한을 잃는다') // 잘못된 키는 'invalid_secret'
test('register_display: 잘못된 키는 invalid_key')
test('join_room: 같은 uid 재호출은 같은 participant_id')
test('join_room: 이름 중복은 name_taken')
test('join_room: 공백만인 이름과 21자 이름은 invalid_name, 이모지 이름 "🐱고양이"는 허용') // Review Focus 4
test('join_room: 없는 코드는 room_not_found, 소문자 코드는 대문자로 처리')
test('테이블 직접 select 는 빈 결과 또는 권한 오류') // client.from('rooms').select() → data 길이 0 또는 error
```

`room_full` 은 Task 4의 `update_settings` 로 상한을 2로 낮춘 뒤 검증한다(Task 4 테스트에 포함).

- [ ] **Step 2: `npx vitest run tests/buzzer/rooms.test.ts`** → FAIL(함수 없음)
- [ ] **Step 3: 마이그레이션 작성.**
  - 테이블마다 `enable row level security` 를 켜고 정책은 만들지 않는다.
  - 함수는 `security definer set search_path = public, extensions` 로 만든다. `revoke execute ... from public` 후 `grant execute ... to authenticated` 를 한다(헬퍼는 grant하지 않는다).
  - 키는 `encode(extensions.gen_random_bytes(24), 'hex')` 로 만든다.
  - 방 코드는 알파벳에서 무작위 6자를 고르고, 충돌하면 최대 10회 재시도한다.
- [ ] **Step 4: `npm run db:push`** 후 Step 2 명령 → PASS
- [ ] **Step 5: 커밋.** `git commit -m "부저: 스키마와 방/참여 RPC"`

### Task 3: 라운드 전이, `buzz`, 조회 RPC

**Files:**
- Create: `supabase/migrations/20261208000002_buzzer_rounds.sql`, `tests/buzzer/rounds.test.ts`

**Interfaces:**
- Consumes: Task 2의 테이블과 헬퍼
- Produces:
  - `open_round(p_code text) returns void`: `locked` → `open`, `opened_at=now()`
  - `close_round(p_code text) returns void`: `open` → `closed`, `closed_at=now()`
  - `next_round(p_code text) returns void`: 새 라운드(number+1, locked)를 만든다. 현재 라운드는 그대로 둔다.
  - `buzz(p_round_id uuid) returns jsonb`. 반환 형태는 아래 중 하나다.
    - `{ok:true, rank:int|null, delta_ms:int|null}`: rank와 delta_ms는 `send_results_to_participants` 일 때만 채운다.
    - `{ok:false, reason:'not_open'|'already_buzzed'|'not_current_round'}`
    - `{ok:false, reason:'penalty', penalty_remaining_ms:int}`
    - 참여자가 아니면 `not_participant`, 내보내졌으면 `kicked` 를 raise한다.
    - 첫 부저이고 `current_turn_participant_id` 가 null이면 그 사람에게 차례를 준다.
  - `get_room_view(p_code text, p_known_version int default null) returns jsonb`: 진행자이거나 등록된 전광판만 호출할 수 있다(아니면 `not_host`). `p_known_version = state_version` 이면 `{changed:false, version}` 만 반환한다. 아니면 아래 형태다.

```ts
{ changed: true, version: number,
  room: { code, settings: RoomSettings },
  round: { id, number, status, opened_at, current_turn_participant_id, winner_participant_id, finished_at },
  buzzes: { id: number, participant_id, name, rank: number, delta_ms: number, result: 'correct'|'wrong'|null }[], // rank 오름차순
  participants: { id, name, score, penalty_remaining_ms: number }[], // kicked 제외, score 내림차순
  participant_count: number }
```

  - `get_my_view(p_code text) returns jsonb`:

```ts
{ joined: boolean, kicked: boolean, participant: { id, name, score } | null,
  settings: { display_mode, send_results_to_participants, scoring_enabled },
  round: { id, number, status, finished: boolean },
  my_buzz: { rank: number|null, delta_ms: number|null, result: 'correct'|'wrong'|null } | null, // result 는 send_results 일 때만
  is_my_turn: boolean,               // send_results 일 때만 true 가능
  penalty_remaining_ms: number,      // 설정과 무관하게 항상(본인 정보)
  results: { winner_name: string|null, buzzes: { name, rank, result }[] } | null } // send_results 일 때만, display_mode 적용
```

  - 상태를 바꾸는 모든 RPC는 `_bump` 를 호출한다.
  - 순위는 `pressed_at, id` 순이다. `delta_ms` 는 첫 부저와의 차이(ms, 정수)다.

- [ ] **Step 1: 실패하는 테스트 작성.** `tests/buzzer/rounds.test.ts`(진행자 1, 참여자 3, 전광판 1을 `beforeAll` 에서 준비)

```ts
test('열리기 전 buzz 는 not_open 이고 기록되지 않는다')
test('open 후 A,B,C 순서로 누르면 rank 1,2,3, A의 delta_ms 0, B,C 는 0 이상 증가')
test('같은 라운드 두 번째 buzz 는 already_buzzed')
test('close_round 후 buzz 는 not_open')
test('next_round 후 이전 round_id 로 buzz 하면 not_current_round')
test('참여자가 open_round 호출 시 not_host')
test('get_room_view: 진행자와 등록된 전광판은 가능, 참여자는 not_host')
test('get_room_view: 같은 version 을 넘기면 changed:false')
test('첫 부저를 누른 사람에게 current_turn 이 간다')
```

- [ ] **Step 2: 실행** → FAIL
- [ ] **Step 3: 마이그레이션 구현**
- [ ] **Step 4: `npm run db:push`, 테스트 PASS**
- [ ] **Step 5: 커밋.** `git commit -m "부저: 라운드 전이, buzz, 조회 RPC"`

### Task 4: 판정, 점수, 패널티, 설정, 내보내기 RPC

**Files:**
- Create: `supabase/migrations/20261208000003_buzzer_judge.sql`, `tests/buzzer/judge.test.ts`

**Interfaces:**
- Produces:
  - `judge(p_buzz_id bigint, p_correct boolean) returns void`: 스펙 5.3.1, 5.3.2 규칙을 따른다.
    - 정답: `scoring_enabled` 이면 score +1, `winner_participant_id` 와 `finished_at` 기록, 라운드가 `open` 이면 `closed` 로 바꾼다. `current_turn=null`.
    - 오답: `penalty_enabled` 이면 `penalty_until = now() + penalty_seconds`. 그 뒤 `pass_on_wrong` 이면 판정을 받지 않은 가장 빠른 부저에게 차례를 넘기고(없으면 null), 아니면 null로 둔다.
    - 이미 판정된 부저나 종료된 라운드는 아무것도 바꾸지 않는다(오류 없음).
  - `adjust_score(p_participant_id uuid, p_delta int) returns void`
  - `clear_penalty(p_participant_id uuid) returns void`
  - `update_settings(p_code text, p_settings jsonb) returns void`: 부분 업데이트다. 허용 키는 6개 설정과 `max_participants` 다. 범위를 벗어나면 `invalid_settings`.
  - `kick(p_participant_id uuid) returns void`: `kicked=true`. 차례였다면 `pass_on_wrong` 규칙으로 넘긴다.

- [ ] **Step 1: 실패하는 테스트 작성.** `tests/buzzer/judge.test.ts`

```ts
test('정답: 점수 +1, winner 기록, status closed, 이후 buzz 는 not_open')
test('scoring_enabled=false 면 정답이어도 점수 불변')
test('오답 + pass_on_wrong: 차례가 2등에게, 2등도 오답이면 3등에게, 모두 오답이면 current_turn null 이고 winner null')
test('오답 + pass_on_wrong=false: current_turn null')
test('penalty_enabled, penalty_seconds=5: 오답자는 next_round+open_round 직후 buzz 시 reason penalty, penalty_remaining_ms 는 1..5000')
test('패널티 6초 경과 후 다음 라운드에서는 buzz 성공') // 실제 대기, testTimeout 20s 안
test('clear_penalty 후 즉시 buzz 가능')
test('get_my_view.penalty_remaining_ms 는 send_results=false 여도 값이 있다')
test('send_results=false 면 buzz 반환 rank/delta_ms 가 null, get_my_view.results 는 null, is_my_turn 은 false')
test('display_mode=first_only, send_results=true 면 get_my_view.results.buzzes 는 1건')
test('update_settings: penalty_seconds 4 와 301 은 invalid_settings, max_participants 가 app_config(50) 초과면 invalid_settings')
test('max_participants=2 로 낮춘 뒤 세 번째 join_room 은 room_full')
test('kick: 내보낸 uid 의 join_room 은 kicked, buzz 는 kicked')
test('참여자가 judge/adjust_score/update_settings/kick/clear_penalty 를 호출하면 not_host')
```

- [ ] **Step 2: 실행** → FAIL
- [ ] **Step 3: 마이그레이션 구현.** `join_room` 에 `room_full` 검사가 Task 2에서 빠졌다면 여기서 `create or replace` 로 보강한다.
- [ ] **Step 4: `npm run db:push`, `npm test`** → 전부 PASS
- [ ] **Step 5: 커밋.** `git commit -m "부저: 판정, 점수, 패널티, 설정, 내보내기 RPC"`

### Task 5: Realtime Broadcast와 채널 권한

**Files:**
- Create: `supabase/migrations/20261208000004_buzzer_realtime.sql`, `tests/buzzer/realtime.test.ts`

**Interfaces:**
- Produces:
  - 토픽 `room:{CODE}`, 비공개 채널, 이벤트 이름 `room_event`
  - payload: `{ kind: 'round_opened'|'round_closed'|'round_next'|'judged'|'settings'|'kicked', round_id: string, round_number: number, status: RoundStatus }`
    - 결과, 순위, 이름은 **절대 넣지 않는다.** 참여자는 이 신호를 받고 `get_my_view` 로 읽는다.
  - 전송 지점: `open_round`, `close_round`, `next_round`, `judge`, `update_settings`, `kick` 의 끝에서 `realtime.send(payload, 'room_event', 'room:'||code, true)` 를 **한 번만** 호출한다. 정답 판정이 마감을 함께 일으켜도 `judged` 1건으로 보낸다.
  - `is_room_member(p_code text) returns boolean`: 진행자, 등록 전광판, kicked가 아닌 참여자일 때 true
  - 정책: `realtime.messages` select `to authenticated using (realtime.topic() like 'room:%' and public.is_room_member(split_part(realtime.topic(), ':', 2)))`

- [ ] **Step 1: 실패하는 테스트 작성.** `tests/buzzer/realtime.test.ts`

```ts
test('참여자는 room:{code} 를 구독해 open_round 시 kind round_opened, status open 을 받는다') // setAuth 후 subscribe, 5초 내 수신
test('payload 에 name/rank/buzzes 키가 없다')
test('방에 참여하지 않은 uid 의 구독은 CHANNEL_ERROR 이거나 메시지를 받지 못한다')
test('정답 판정은 judged 1건만 보낸다(round_closed 가 따로 오지 않음)') // 2초 수집 후 개수 확인
```

- [ ] **Step 2: 실행** → FAIL
- [ ] **Step 3: 마이그레이션 구현.** 기존 RPC는 `create or replace` 로 전송 호출을 추가한다.
- [ ] **Step 4: `npm run db:push`, `npm test`** → PASS
- [ ] **Step 5: 커밋.** `git commit -m "부저: Realtime 신호와 채널 권한"`

### Task 6: 클라이언트 데이터 계층

**Files:**
- Create: `lib/buzzer/types.ts`, `lib/buzzer/api.ts`, `lib/buzzer/logic.ts`, `lib/buzzer/logic.test.ts`, `lib/buzzer/hooks.ts`

**Interfaces:**
- Consumes: Task 1의 `getSupabase`, `ensureSession`. Task 3~5의 RPC 반환 형태.
- Produces:
  - `types.ts`: `RoundStatus`, `DisplayMode`, `RoomSettings`, `RoomView`, `MyView`, `BuzzResult`, `RoomEvent`(Task 3·5 형태 그대로), `BuzzerErrorCode`
  - `api.ts`:
    - `buzzerApi(role: BuzzerRole)` 는 각 RPC의 camelCase 래퍼를 반환한다. 예: `createRoom()`, `claimHost(code, secret)`, `getHostLinks(code)`, `registerDisplay(code, key)`, `joinRoom(code, name)`, `openRound(code)`, `closeRound(code)`, `nextRound(code)`, `buzz(roundId)`, `judge(buzzId, correct)`, `adjustScore(pid, delta)`, `clearPenalty(pid)`, `updateSettings(code, partial)`, `kick(pid)`, `getRoomView(code, knownVersion?)`, `getMyView(code)`
    - 오류는 `BuzzerError { code: BuzzerErrorCode }` 로 throw한다.
    - `errorMessage(code: BuzzerErrorCode): string` 은 한국어 문구를 반환한다. 예: `room_full` → "방이 가득 찼습니다", `name_taken` → "이미 사용 중인 이름입니다", `kicked` → "진행자가 방에서 내보냈습니다"
  - `logic.ts`:
    - `normalizeRoomCode(input: string): string | null`
    - `visibleBuzzes<T>(buzzes: T[], mode: DisplayMode): T[]`
    - `formatDelta(ms: number): string`
    - `pollInterval(round: RoomView['round']): number`: `open` 이거나 (`closed` 이고 `finished_at` 없음)이면 400, 그 외는 3000
    - `createSingleFlight<A extends unknown[], R>(fn: (...a: A) => Promise<R>): (...a: A) => Promise<R> | undefined`: 진행 중이면 undefined
  - `hooks.ts`:
    - `useRoomEvents(role, code, onEvent: (e: RoomEvent) => void): { connected: boolean }`
      - `setAuth` 후 비공개 채널을 구독한다.
      - `visibilitychange`(visible)와 `online` 이벤트에서 재구독하고, 합성 이벤트 `{kind:'resync'}` 를 `onEvent` 로 보낸다.
    - `usePolling<T>(fetch: (known?: number) => Promise<T & { version: number }>, intervalFor: (last: T | null) => number): T | null`: `changed:false` 응답이면 직전 값을 유지한다.
    - `useCountdown(remainingMs: number | null): number`: 남은 초를 올림한다. 수신 시점의 `performance.now()` 기준으로 센다.
    - `useWakeLock(active: boolean): void`: 지원하지 않는 브라우저에서는 아무것도 하지 않는다.

- [ ] **Step 1: 실패하는 테스트 작성.** `lib/buzzer/logic.test.ts`

```ts
test('normalizeRoomCode', () => {
  expect(normalizeRoomCode(' abc234 ')).toBe('ABC234');
  expect(normalizeRoomCode('ab c2 34')).toBe('ABC234');
  expect(normalizeRoomCode('https://x.app/collaboration/buzzer/ABC234/host?key=1')).toBe('ABC234');
  expect(normalizeRoomCode('ABC10O')).toBeNull();   // 제외 문자
  expect(normalizeRoomCode('ABC23')).toBeNull();
}); // Review Focus 5
test('visibleBuzzes: first_only 는 첫 항목만, full_order 는 전부, 빈 배열은 빈 배열')
test('formatDelta: 0→"+0.00s", 123→"+0.12s", 1500→"+1.50s"')
test('pollInterval: open→400, closed&미종료→400, closed&종료→3000, locked→3000')
test('createSingleFlight: 진행 중 재호출은 undefined 이고 fn 은 1번만 실행, 완료 후에는 다시 실행') // Review Focus 2
```

- [ ] **Step 2: `npm run test:unit`** → FAIL
- [ ] **Step 3: `types.ts`, `api.ts`, `logic.ts`, `hooks.ts` 구현**
- [ ] **Step 4: `npm run test:unit` PASS, `npm run lint` 에러 0**
- [ ] **Step 5: 커밋.** `git commit -m "부저: 클라이언트 데이터 계층"`

### Task 7: 로비와 내비게이션 등록

**Files:**
- Create: `app/collaboration/buzzer/page.tsx`
- Modify: `components/app-sidebar.tsx`(Collaboration items), `app/page.tsx`(Collaboration tools), `components/search-dialog.tsx`

**Interfaces:**
- Consumes: `buzzerApi('host').createRoom`, `ensureSession`, `normalizeRoomCode`, `errorMessage`
- Produces: 라우트 `/collaboration/buzzer`. 메뉴 항목 `{ title: "Buzzer", url: "/collaboration/buzzer" }`, 대시보드·검색 설명은 "실시간 온라인 부저".

- [ ] **Step 1: 로비 구현.** 레이아웃은 Planning Poker 로비와 같은 2카드 구성이다.
  - "방 만들기": `createRoom` 후 `router.push(\`/collaboration/buzzer/${code}/host\`)`
  - "방 참여": 입력값을 `normalizeRoomCode` 로 정리해 참여자 페이지로 이동한다. 유효하지 않으면 "올바른 방 코드가 아닙니다"를 표시한다.
- [ ] **Step 2: 사이드바, 대시보드, 검색에 항목 추가.** 아이콘은 lucide `BellRing` 이다.
- [ ] **Step 3: `npm run build`, `npm run lint`** → 에러 0
- [ ] **Step 4: 커밋.** `git commit -m "부저: 로비와 메뉴 등록"`

### Task 8: 참여자 화면

**Files:**
- Create: `app/collaboration/buzzer/[code]/page.tsx`, `app/collaboration/buzzer/_components/name-dialog.tsx`

**Interfaces:**
- Consumes:
  - `buzzerApi('participant')`: `joinRoom`, `getMyView`, `buzz`
  - `useRoomEvents('participant', …)`, `useCountdown`, `useWakeLock`, `createSingleFlight`, `errorMessage`
- Produces: `NameDialog({ open, defaultName, error, onSubmit(name) })`. 진행자 화면에서는 쓰지 않는다. localStorage 키는 `buzzer-name`.

- [ ] **Step 1: 구현.**
  - **입장 흐름**: `ensureSession` → `getMyView(code)`. `joined=false` 면 `NameDialog` 를 띄운다. `room_not_found` 이면 안내 후 로비 링크를 보여준다.
  - **버튼**: `pointerdown` 에서 `createSingleFlight(buzz)` 를 호출하고, 성공하면 `navigator.vibrate?.(60)`.
    - 크기는 `min-h-[50vh]` 이고 `touch-action: manipulation` 과 `select-none` 을 준다.
    - 상태별 색과 문구(스펙 7절): 잠김 / 누르세요! / 눌렀음·N번째 / "N초 후 다시 누를 수 있어요" / 종료 / "내 차례!"
  - **이벤트 처리**:
    - `room_event` 의 `status` 로 버튼 활성 여부를 **즉시** 바꾼다.
    - 그 뒤 `getMyView` 를 다시 읽는다. `round_opened` 가 아니면 0~250ms 무작위로 늦춰서 동시에 몰리지 않게 한다.
    - `resync` 이벤트를 받으면 바로 `getMyView` 를 다시 읽는다.
  - **결과 표시**: `results` 가 있으면 `display_mode` 대로 보여준다. 점수 기능이 켜져 있으면 내 점수를 보여준다.
  - **화면 꺼짐 방지**: `useWakeLock(true)`
  - **내보내기**: `getMyView` 가 `kicked:true` 를 주거나 `buzz` 가 `kicked` 오류를 내면 "진행자가 방에서 내보냈습니다"를 표시하고 버튼을 없앤다. 내보내진 사람은 채널 권한을 잃어 `kicked` 신호를 못 받을 수 있으므로 두 경로를 모두 처리한다.
- [ ] **Step 2: `npm run build`, `npm run lint`**
- [ ] **Step 3: 브라우저 확인**(`npm run dev`, ego-browser, `?debugIdentity=p1` / `p2` 두 탭)
  - 이름 입력 → 잠김 표시
  - 같은 이름으로 두 번째 탭 입장 → "이미 사용 중인 이름입니다"
  - 새로고침 후 이름 Dialog 없이 같은 참여자로 복귀
  - 라운드 진행(열기·누르기·순위)은 진행자 화면이 생기는 Task 9 Step 3에서 함께 확인한다.
- [ ] **Step 4: 커밋.** `git commit -m "부저: 참여자 화면"`

### Task 9: 진행자 화면

**Files:**
- Create:
  - `app/collaboration/buzzer/[code]/host/page.tsx`
  - `app/collaboration/buzzer/_components/buzz-list.tsx`
  - `app/collaboration/buzzer/_components/scoreboard.tsx`
  - `app/collaboration/buzzer/_components/host-settings.tsx`
  - `app/collaboration/buzzer/_components/join-qr.tsx`

**Interfaces:**
- Consumes: `buzzerApi('host')` 전체, `usePolling`, `pollInterval`, `formatDelta`
- Produces(전광판이 재사용):
  - `BuzzList({ buzzes, currentTurnId, onJudge? })`: `onJudge` 가 없으면 읽기 전용
  - `Scoreboard({ participants, onAdjust?, onKick?, onClearPenalty? })`
  - `JoinQr({ url, size })`: `qrcode.react` 의 `QRCodeSVG`

- [ ] **Step 1: 구현.**
  - **진행자 확인**: `?key=` 가 있으면 `claimHost` 후 `router.replace` 로 key를 주소에서 제거한다. 진행자가 아니면 "진행자 권한이 없습니다" 안내를 보여준다.
  - **조작 버튼**: 부저 열기, 접수 마감, 다음 라운드. 상태에 맞지 않는 버튼은 비활성화한다.
  - **순서 목록**: `BuzzList` 에 정답/오답 버튼과 현재 차례 강조를 넣는다.
  - **점수표**: `Scoreboard` 에 ±1 조정, 내보내기, 패널티 남은 시간 표시와 해제를 넣는다. 내보내기는 확인 Dialog를 거친다.
  - **설정**: `HostSettings` 는 6개 설정과 `max_participants` 를 다룬다. 바꾸면 즉시 `updateSettings` 를 호출한다.
  - **링크 공유**: `getHostLinks` 로 참여 링크, 진행자 링크, 전광판 링크 복사 버튼을 만든다. 참여 QR도 보여준다.
  - **데이터 갱신**: `usePolling(getRoomView, pollInterval)`. 각 조작 뒤에는 즉시 한 번 다시 읽는다.
- [ ] **Step 2: `npm run build`, `npm run lint`**
- [ ] **Step 3: 브라우저 확인**(진행자 탭 + 참여자 `debugIdentity` 3탭)
  - 열기 → 3명 누르기 → 순서와 시간 차이 표시
  - 1등 오답 → 차례가 2등으로 넘어감
  - 정답 → 점수 +1, 마감
  - 패널티(5초) 켜고 오답 → 참여자 탭에 카운트다운 → 해제 버튼
- [ ] **Step 4: Review Focus 1 확인(참여자 화면).** 라운드가 잠긴 상태에서 참여자 탭을 다른 탭으로 전환해 백그라운드로 보낸다. 그동안 진행자가 부저를 열고 다른 참여자가 누른다. 참여자 탭으로 돌아오면 1초 안에 버튼이 "누르세요!"로 바뀌어야 하고, 누르면 정상 순위가 나와야 한다.
- [ ] **Step 5: Review Focus 3 확인.**
  - 판정 도중 진행자 탭을 새로고침하면 순서, 판정, 점수, 차례가 그대로여야 한다.
  - 다른 `debugIdentity` 탭에서 진행자 링크를 열면 진행자가 넘어가고, 이전 탭의 조작은 `not_host` 안내가 떠야 한다.
- [ ] **Step 6: 커밋.** `git commit -m "부저: 진행자 화면"`

### Task 10: 전광판 화면

**Files:**
- Create: `app/collaboration/buzzer/[code]/display/page.tsx`

**Interfaces:**
- Consumes: `buzzerApi('display').registerDisplay`, `getRoomView`, `usePolling`, `visibleBuzzes`, `BuzzList`(읽기 전용), `JoinQr`, `formatDelta`

- [ ] **Step 1: 구현.**
  - **진입**: `?key=` 로 `registerDisplay` 후 key를 주소에서 제거한다. 실패하면 "전광판 링크가 올바르지 않습니다".
  - **잠김 상태**: 참여 QR(크게)과 방 코드
  - **열림·마감 상태**: `visibleBuzzes(view.buzzes, settings.display_mode)` 를 큰 글씨(1등은 `text-7xl` 이상)로 보여준다. 정답자가 나오면 강조한다.
  - **점수**: 점수 기능이 켜져 있으면 점수 순위 상위 10명
  - 조작 버튼과 사이드바 없이 전체 화면을 쓴다. `layout` 이 사이드바를 감싸므로 페이지 안에서 `fixed inset-0 z-50` 오버레이로 덮는다.
- [ ] **Step 2: `npm run build`, `npm run lint`**
- [ ] **Step 3: 브라우저 확인.** 진행자에서 `display_mode` 를 `first_only` 로 바꾸면 전광판에 1등만 보여야 한다. 참여자 탭(`send_results=true`)도 같은 방식이어야 한다. `send_results=false` 면 참여자 탭에는 "눌렀음"만 보여야 한다.
- [ ] **Step 4: 커밋.** `git commit -m "부저: 전광판 화면"`

### Task 11: 문서와 전체 검증

**Files:**
- Modify: `README.md`, `CLAUDE.md`
- Create: `scripts/buzzer-load.mjs`

- [ ] **Step 1: README 작성.**
  - Buzzer 기능 설명, 프로젝트 구조, 환경 변수 2개 추가
  - **Supabase 설정 절차**: link, `npm run db:push`, 익명 로그인 켜기, 익명 한도 500
  - **행사 전 체크리스트**: 전날·당일 아침에 방을 하나 만들어 동작 확인(7일 무활동 일시정지 대비), 인원 상한 확인
  - 인원 상한 바꾸는 방법: `update app_config set value='100' where key='max_participants_per_room'`, Pro 플랜 필요
- [ ] **Step 2: CLAUDE.md 갱신.** Collaboration 도구 목록에 Buzzer를 넣는다. Key Dependencies에 Supabase를 넣는다. `npm test` / `npm run test:unit` / `npm run db:push` 명령과 "테스트는 원격 Supabase에 데이터를 만든다"는 주의를 적는다.
- [ ] **Step 3: `scripts/buzzer-load.mjs` 작성.**
  - 인자: `--code <CODE> --n 40`
  - 익명 클라이언트 N개를 만들어 `join_room` 한 뒤 대기한다.
  - 진행자 화면에서 부저를 열면 Broadcast 수신 즉시 전원이 `buzz` 를 호출한다.
  - 마지막에 성공/거부 개수와 연결 끊김(`CHANNEL_ERROR`/`CLOSED`) 개수를 출력한다.
- [ ] **Step 4: 부하 확인.** `node scripts/buzzer-load.mjs --code <CODE> --n 40` 을 실행한다. 진행자 화면에서 열기 → 40건 모두 성공하고, 순위가 1..40으로 중복 없이 매겨지고, 끊김이 0이어야 한다.
- [ ] **Step 5: 최종 검증.**
  - `npm run build`, `npm run lint`(에러 0), `npm test`(PASS)
  - ego-browser로 진행자 1 + 전광판 1 + 참여자 3 시나리오를 처음부터 끝까지 1회 수행한다.
- [ ] **Step 6: 커밋.** `git commit -m "부저: 문서와 부하 확인 스크립트"`
