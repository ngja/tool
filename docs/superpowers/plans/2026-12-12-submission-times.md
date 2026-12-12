# 제출 기록(누가 몇 초 만에 냈는지) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 함께하는 게임 4종의 진행자 화면·전광판에 참가자별 제출 순서와 처음/마지막 제출까지 걸린 시간, 고친 횟수를 실시간으로 보여 준다.

**Architecture:** 마이그레이션 0016이 `party_answers` 에 `first_submitted_at`·`edits` 를 더하고 BEFORE UPDATE 트리거로 유지하며, `party_get_room_view` 참가자 항목에 서버 시계 기준 `first_ms`/`last_ms`/`edits` 를 붙인다. 화면은 순수 함수(`lib/game/party/submission.ts`)로 줄을 만들고 공용 부품 `SubmissionBoard` 가 그린다.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind v4, shadcn, Supabase(Postgres plpgsql), Vitest

**Spec:** `docs/superpowers/specs/2026-12-12-submission-times-design.md`

## Global Constraints

- 변경은 새 마이그레이션 `supabase/migrations/20261212000016_party_submit_times.sql` 로만. 0010–0015 는 고치지 않는다.
- 공개 전 응답에 `answer`, `picks`, `correct`, `points` 를 넣지 않는다(지금과 같음). 새 필드 `first_ms`, `last_ms`, `edits` 는 공개 전에도 보낸다.
- 기준 시각 = `coalesce(rd.pick_at, rd.opened_at)`.
- 같은 답을 다시 내면 `submitted_at`·`edits` 가 바뀌지 않는다. 공개(채점) UPDATE 는 기록을 바꾸지 않는다.
- 시간 표시: 60초 미만 `2.8초`(소수 한 자리, 버림 아닌 반올림), 60초 이상 `1분 5.2초`.
- 한국어 UI, shadcn 컴포넌트, 새 lint 오류 없음. 커밋은 사용자가 요청할 때만(작업 중 커밋 없음).
- `tests/party/` 와 `npm run db:push` 는 운영 Supabase 를 쓴다. `db:push` 는 사용자 승인 뒤에.

## Review Focus

1. 만국기 연장전: 이번 판 대상이 아닌 사람(`in_round = false`)은 패널에 "대기"로 남지 않고 빠진다.
2. 진행 중 내보낸 사람: 패널과 "n / m명" 에서 빠진다(room view 가 이미 kicked 를 거름).
3. 마감 뒤·공개 뒤 아무도 안 낸 판: 패널이 빈 순위 없이 전원 "미제출"로 오류 없이 그려진다.
4. 0.7초 폴링 사이에 같은 사람이 여러 번 고침: `edits` 는 실제로 답이 바뀐 횟수만 센다(같은 답 재제출 제외).
5. 참가자 50명: 전광판 옆 칸이 넘치지 않고 스크롤된다.

---

### Task 1: 제출 줄 계산(순수 함수)과 타입

**Files:**
- Create: `lib/game/party/submission.ts`
- Test: `lib/game/party/submission.test.ts`
- Modify: `lib/game/party/types.ts` (`PartyParticipant`)

**Interfaces:**
- Produces:
  - `PartyParticipant` 에 `first_ms: number | null; last_ms: number | null; edits: number` 추가
  - `type SubmissionRow = { id: string; name: string; rank: number | null; firstMs: number | null; lastMs: number | null; edits: number; status: "submitted" | "waiting" | "missing" }`
  - `submissionRows(participants: Pick<PartyParticipant, "id" | "name" | "in_round" | "first_ms" | "last_ms" | "edits">[], revealed: boolean): SubmissionRow[]`
  - `formatSubmitTime(ms: number): string`

- [ ] **Step 1: 실패하는 테스트**

```ts
describe("submissionRows", () => {
  const p = (id: string, first: number | null, opts: Partial<{ last: number; edits: number; in_round: boolean }> = {}) => ({
    id, name: id.toUpperCase(), in_round: opts.in_round ?? true, first_ms: first, last_ms: first === null ? null : (opts.last ?? first), edits: opts.edits ?? 0,
  })
  it("낸 사람은 처음 시각 순으로 순위, 같으면 이름순, 안 낸 사람은 아래에 대기", () => {
    const rows = submissionRows([p("c", null), p("b", 3200, { last: 9100, edits: 2 }), p("a", 2800), p("d", 3200)], false)
    expect(rows.map((r) => [r.id, r.rank, r.status])).toEqual([["a", 1, "submitted"], ["b", 2, "submitted"], ["d", 3, "submitted"], ["c", null, "waiting"]])
    expect(rows[1]).toMatchObject({ firstMs: 3200, lastMs: 9100, edits: 2 })
  })
  it("공개 뒤 안 낸 사람은 미제출", () => {
    expect(submissionRows([p("a", null)], true)[0].status).toBe("missing")
  })
  it("이번 판 대상이 아닌 사람은 뺀다", () => {
    expect(submissionRows([p("a", 1000), p("b", null, { in_round: false })], false).map((r) => r.id)).toEqual(["a"])
  })
  it("빈 목록", () => expect(submissionRows([], true)).toEqual([]))
})
describe("formatSubmitTime", () => {
  it.each([[0, "0.0초"], [2849, "2.8초"], [2850, "2.9초"], [59949, "59.9초"], [59950, "1분 0.0초"], [65200, "1분 5.2초"], [125000, "2분 5.0초"]])("%i → %s", (ms, text) =>
    expect(formatSubmitTime(ms)).toBe(text))
})
```

- [ ] **Step 2: 실행해 실패 확인** — `npx vitest run lib/game/party/submission` → FAIL (모듈 없음)
- [ ] **Step 3: 구현** — 정렬은 `firstMs` 오름차순 후 `name.localeCompare(..., "ko")`. `formatSubmitTime` 은 0.1초 단위로 반올림한 뒤(`Math.round(ms / 100)`) 분/초로 나눈다(그래서 59950 → `1분 0.0초`). `types.ts` 에 세 필드 추가.
- [ ] **Step 4: 통과 확인** — `npx vitest run lib/game/party/submission` → PASS, `npx tsc --noEmit -p .` → 오류 없음

### Task 2: 마이그레이션 0016과 통합 테스트

**Files:**
- Create: `supabase/migrations/20261212000016_party_submit_times.sql`
- Create: `tests/party/submit-times.test.ts`
- Modify: `tests/party/poker.test.ts` (고르기 뒤 검사에 기록 확인 추가)

**Interfaces:**
- Consumes: `party_get_room_view` (0012 정의), `party_submit_answer`, `party_submit_picks`, `party_reveal`
- Produces: room view `participants[]` 의 `first_ms` (bigint ms | null), `last_ms`, `edits` (int, 미제출이면 0)

- [ ] **Step 1: 실패하는 통합 테스트** `tests/party/submit-times.test.ts` — 네모세기 방(`party.test.ts` 의 `setup`/`RECT`/`RECT_ANSWER` 패턴을 그대로 복사), 플레이어 3명, 디스플레이 등록:
  - 문제 열기 → P1 답 5 제출, 약 400ms 뒤 P2 답 `RECT_ANSWER`, 약 400ms 뒤 P2 같은 답 다시, P1 `RECT_ANSWER` 로 고침.
  - 진행자 room view: P1 `first_ms` ≥ 0, `last_ms` > `first_ms`, `edits` = 1; P2 `edits` = 0, `last_ms` = `first_ms`(같은 답 재제출은 기록 안 바뀜); P3 `first_ms`/`last_ms` null, `edits` 0; 모두 `answer`·`correct`·`picks`·`points` null(공개 전).
  - 전광판 room view 의 같은 세 필드가 진행자 것과 같다.
  - 진행자 `party_reveal` 뒤 room view: P1·P2 의 `first_ms`/`last_ms`/`edits` 가 공개 전 값과 같다, `correct` 는 둘 다 true.
- [ ] **Step 2: `tests/party/poker.test.ts`** 의 고르기 뒤 검사에 추가: 다시 고른 플레이어(현재 재제출 케이스)의 `edits` = 1, `first_ms` ≥ 0 이고 30000 미만(기준이 `pick_at` 이므로 25초 대기분이 들어가지 않음). `RoomView` 타입에 세 필드 추가.
- [ ] **Step 3: 실행해 실패 확인** — `npx vitest run tests/party/submit-times` → FAIL (`first_ms` undefined). (원격에 0016 이 아직 없으므로)
- [ ] **Step 4: 마이그레이션 작성**
  - `alter table public.party_answers add column first_submitted_at timestamptz, add column edits int not null default 0;` → `update ... set first_submitted_at = submitted_at;` → `alter column first_submitted_at set default now(), set not null`.
  - 트리거 함수 `public._party_answers_keep_times()` (plpgsql, `returns trigger`), `before update on public.party_answers for each row`:
    ```sql
    new.first_submitted_at := old.first_submitted_at;
    if new.value is distinct from old.value or new.picks is distinct from old.picks then
      new.edits := old.edits + 1;
    else
      new.submitted_at := old.submitted_at;
      new.edits := old.edits;
    end if;
    return new;
    ```
    공개 UPDATE 는 `value`/`picks` 를 건드리지 않아 else 분기로 기록이 유지된다. 트리거 함수는 `revoke all ... from public, anon, authenticated`.
  - `party_get_room_view`: 0012 본문을 그대로 옮기고 participants 의 `jsonb_build_object` 에 추가:
    `'first_ms', case when a.participant_id is not null then floor(extract(epoch from (a.first_submitted_at - coalesce(rd.pick_at, rd.opened_at))) * 1000)::bigint end`,
    `'last_ms'` (같은 식, `a.submitted_at`), `'edits', coalesce(a.edits, 0)`.
- [ ] **Step 5: 로컬 검증** — 일회용 `postgres:16-alpine` 컨테이너(`MSYS_NO_PATHCONV=1`)에서 최소 스키마(`party_answers` 만 + 트리거)로 트리거 동작 확인: 다른 값 UPDATE → edits 1·submitted_at 갱신, 같은 값 → 둘 다 유지, `correct` 만 UPDATE → 유지. 끝나면 컨테이너 제거(`--rm`).
- [ ] **Step 6:** GREEN 은 Task 5 에서 원격 적용 뒤 확인한다(원격 쓰기 승인 필요).

### Task 3: 공용 패널과 큐브·네모세기 화면

**Files:**
- Create: `app/game/_party/submission-board.tsx`
- Modify: `app/game/_party/host-room.tsx`, `app/game/_party/display-room.tsx`

**Interfaces:**
- Consumes: `submissionRows`, `formatSubmitTime`, `PartyParticipant` (Task 1)
- Produces: `SubmissionBoard({ participants: PartyParticipant[]; revealed: boolean; result?: (p: PartyParticipant) => { text: string; tone: "good" | "bad" | "neutral" } | null; tone?: "light" | "dark"; className?: string })` — 머리줄 `제출 현황 · {낸 수} / {대상 수}명`, 줄: 순위, 이름, 처음 시각(크게), `수정 N회 · 마지막 시각`(작게, edits > 0 일 때), 공개 뒤 결과 배지, 미제출/대기 표시. 목록 영역은 `overflow-auto`(Review Focus 5).

- [ ] **Step 1:** `submission-board.tsx` 작성(Badge 등 shadcn 사용, 다크 톤은 전광판용 `bg-white/5` 계열).
- [ ] **Step 2: 전광판** `display-room.tsx`: 진행 중 "제출 n / m" 숫자 상자와 공개 뒤 "맞힌 사람" 상자를 `SubmissionBoard`(tone dark, `result` = `correct` 이면 `{text:"맞음",tone:"good"}`, 답 있고 틀리면 `{text:"틀림",tone:"bad"}`)로 바꾼다. 라운드가 없으면 패널 숨김. 점수 패널은 그대로.
- [ ] **Step 3: 진행자** `host-room.tsx`: 참가자 카드 위(또는 옆)에 `SubmissionBoard` 카드. 참가자 목록의 진행 중 `AnswerStatus` "제출/대기"는 패널과 중복이므로 진행 중에는 그리지 않는다(공개 뒤 답·차이 표시는 유지).
- [ ] **Step 4: 확인** — `npx tsc --noEmit -p .`, `npx eslint app/game lib/game` → 오류 없음

### Task 4: 만국기·기억 포커 화면

**Files:**
- Modify: `app/game/flags/_components/flag-host-room.tsx`, `app/game/flags/_components/flag-display-room.tsx`, `app/game/memory-poker/_components/poker-host-room.tsx`, `app/game/memory-poker/_components/poker-display-room.tsx`

**Interfaces:**
- Consumes: `SubmissionBoard` (Task 3)

- [ ] **Step 1: 만국기** — 전광판 옆 칸과 진행자 화면에 `SubmissionBoard` 추가, `result` = 공개 뒤 `points !== null` 이면 `{text: \`${points}개\`, tone: points > 0 ? "good" : "bad"}`. `FlagScoreTable` 은 그대로. 진행자 참가자 목록의 진행 중 "제출/대기"는 빼고, 이번 판 대상이 아닌 사람 표시(기존)는 유지.
- [ ] **Step 2: 기억 포커** — 같은 방식, `result` = `points > 0` 이면 `{text:"승",tone:"good"}`, 고른 사람인데 0이면 `{text:"패",tone:"bad"}`. `PokerResultList`·`PokerStandings` 는 그대로. 진행자 참가자 목록의 진행 중 "제출/대기"는 뺀다.
- [ ] **Step 3: 확인** — `npx tsc --noEmit -p .`, `npx eslint app/game lib/game` → 오류 없음, `npm run build` → 성공

### Task 5: 원격 적용, 통합 테스트, 문서

**Files:**
- Modify: `CLAUDE.md` (Shared party-game infrastructure 절)

- [ ] **Step 1:** `npm run db:push -- --yes` (사용자 승인 필요) → `Applying migration 20261212000016_party_submit_times.sql` / `Finished supabase db push.`
- [ ] **Step 2:** `npx vitest run tests/party` → 기존 17개 + 새 테스트 모두 PASS (Task 2 GREEN)
- [ ] **Step 3:** CLAUDE.md 공용 인프라 절에 한 줄: 진행자·전광판의 제출 현황(`SubmissionBoard`, `lib/game/party/submission.ts`), room view `first_ms`/`last_ms`/`edits`(기준 `coalesce(pick_at, opened_at)`), 마이그레이션 `…0016` 트리거.
- [ ] **Step 4:** `npx vitest run lib`, `npx eslint app/game lib/game tests/party`, `npm run build` → 모두 통과
