# 기억 포커 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 게임 메뉴에 기억 포커(16장 20초 암기 → 공유 카드 3장 → 뒤집힌 판에서 두 자리 고르기 → 홀덤 족보 승점제)를 로컬 게임과 온라인 방으로 추가한다.

**Architecture:** 순수 로직(카드·족보·생성·승자·시간표)은 `lib/game/memory-poker.ts`. 화면은 `app/game/memory-poker/` 아래 로컬 페이지와 온라인 세 화면(만국기 온라인 구조를 본뜸). 서버는 기존 party 테이블에 `poker` 게임을 더하는 마이그레이션 0014: 라운드 열기 RPC 하나를 새로 두고, 제출·공개·조회 함수에 포커 분기를 넣어 서버가 족보를 판정·채점한다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind v4, shadcn/ui, Supabase(Postgres plpgsql RPC, Realtime Broadcast), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-memory-poker-design.md`

## Global Constraints

- 한국어 UI. 새 UI 부품은 shadcn 컴포넌트(이미 있는 것: button, card, badge, dialog, input, label, switch, toggle-group 등). 세미콜론 없는 기존 코드 스타일.
- 새 페이지는 사이드바(`components/app-sidebar.tsx`), 도구 검색(`components/search-dialog.tsx`), 대시보드(`app/page.tsx`)에 반영. CLAUDE.md 게임 목록 갱신.
- lint 오류를 새로 만들지 않는다(`npx eslint app/game lib/game tests/party`).
- 서버는 security-definer RPC만, 테이블 RLS 정책 없음, 실패는 `raise exception using message = '<code>'`.
- 규칙 값: 16장(4×4, 자리 0..15 왼쪽 위부터 행 순서), 암기 **20초**, 공유 카드 **3장**(16장에 없는 36장에서), 고르는 자리 **2개**, 안내(lead) **5초**, 판 승자 **1점**, 동점 모두 1점, 문양 비교 없음, 판 수 제한 없음, 난이도 없음.
- 한 판 참가자가 1명이면 연습 규칙: 16장으로 만들 수 있는 최고 족보와 같은 값이면 1점.
- 실서버 마이그레이션 적용(`npm run db:push -- --yes`)과 `tests/party/` 실행은 마지막 Task 에서만(승인이 필요할 수 있음).
- 커밋은 사용자가 요청할 때만 한다(이 프로젝트의 규칙). 아래 Task 의 "Commit" 단계는 건너뛰고 작업 트리에 둔다.

## Review Focus

1. 고르기 시작 뒤 휴대폰 상태·응답에 16장이 남지 않는다: 참여자 `get_my_view` 는 `pick_at` 이후 `board` 가 null, 휴대폰 화면은 고르기 단계에서 앞면 카드를 그리지 않는다(Task 4 통합 테스트, Task 6 컴포넌트에서 board 를 쓰지 않음).
2. 아무도 안 고른 판 / 일부만 고른 판: 승자 없음 또는 고른 사람만 비교, 점수 0 이 오류 없이 처리된다(Task 1 `roundWinners`, Task 4 reveal 테스트).
3. 같은 자리를 두 번 누르거나 두 자리 미만 제출: 클라이언트는 두 자리가 되어야 제출 가능, 서버는 `invalid_value`(Task 4).
4. A-2-3-4-5(휠) 스트레이트와 A-high 스트레이트의 순서, 그리고 휠이 6-high 스트레이트보다 낮다(Task 1).
5. 진행 중 참가자가 내보내지거나 새로 들어온 경우: 1인 판정은 공개 시점의 내보내지 않은 참가자 수로 한다(Task 4 SQL, Task 4 테스트의 1인 방 케이스).

---

### Task 1: 카드·족보·생성·승자·시간표 로직

**Files:**
- Create: `lib/game/memory-poker.ts`
- Test: `lib/game/memory-poker.test.ts`

**Interfaces:**
- Produces:
  - `type Card = string` (예 `"As"`, `"Th"`, `"2c"`), `RANKS = "23456789TJQKA"`, `SUITS = "shdc"`, `DECK: Card[]`(52장)
  - `rankOf(card): number`(2..14), `suitOf(card): "s"|"h"|"d"|"c"`, `cardLabel(card): { rank: string /* "10" for T */; suit: "♠"|"♥"|"♦"|"♣"; red: boolean }`
  - `BOARD_SIZE = 16`, `SHARED_SIZE = 3`, `PICK_COUNT = 2`, `MEMORIZE_MS = 20000`, `POKER_LEAD_MS = 5000`
  - `type PokerRound = { board: Card[] /* 16 */; shared: Card[] /* 3 */ }`
  - `generatePokerRound(rnd?: () => number): PokerRound`
  - `type HandCategory = 0|1|2|3|4|5|6|7|8` (하이카드 … 스트레이트 플러시)
  - `type Hand = { category: HandCategory; ranks: number[] /* 길이 5, 모자라면 0 */; value: number; label: string }`
  - `evaluateHand(cards: Card[] /* 5 */): Hand`, `compareHands(a: Hand, b: Hand): number`
  - `handOf(round: PokerRound, picks: number[]): Hand | null` (두 자리가 아니면 null)
  - `bestPicks(round: PokerRound): { hand: Hand; picks: [number, number][] }`
  - `roundWinners(round: PokerRound, picks: Record<string, number[] | null>): string[]`
  - `pokerTimeline(): { leadMs: number; memorizeMs: number; pickAtMs: number }`
  - `type PokerPhase = { kind: "intro" } | { kind: "count"; n: number } | { kind: "memorize"; secondsLeft: number } | { kind: "pick" }`, `pokerPhaseAt(ms: number): PokerPhase`

- [ ] **Step 1: Write the failing tests** (`lib/game/memory-poker.test.ts`, describe 별)

```ts
const h = (s: string) => evaluateHand(s.split(" "))
it("족보 9종", () => {
  expect(h("2c 7d 9h Js Kd").category).toBe(0)
  expect(h("Kc Kd 9h Js 2d").category).toBe(1)
  expect(h("Kc Kd 9h 9s 2d").category).toBe(2)
  expect(h("Kc Kd Kh 9s 2d").category).toBe(3)
  expect(h("5c 6d 7h 8s 9d").category).toBe(4)
  expect(h("2h 7h 9h Jh Kh").category).toBe(5)
  expect(h("Kc Kd Kh 9s 9d").category).toBe(6)
  expect(h("Kc Kd Kh Ks 9d").category).toBe(7)
  expect(h("5h 6h 7h 8h 9h").category).toBe(8)
  expect(h("Th Jh Qh Kh Ah").label).toBe("로열 플러시")
})
it("휠 스트레이트는 5-high, 6-high 보다 낮고 A-high 가 가장 높다", () => {
  expect(h("Ac 2d 3h 4s 5d").ranks[0]).toBe(5)
  expect(compareHands(h("Ac 2d 3h 4s 5d"), h("2c 3d 4h 5s 6d"))).toBeLessThan(0)
  expect(compareHands(h("Tc Jd Qh Ks Ad"), h("9c Td Jh Qs Kd"))).toBeGreaterThan(0)
  expect(h("Qc Kd Ah 2s 3d").category).toBe(0) // 돌아가는 스트레이트 없음
})
it("같은 족보는 조합 숫자, 그다음 키커", () => {
  expect(compareHands(h("Kc Kd 9h 9s 2d"), h("Qc Qd Jh Js Ad"))).toBeGreaterThan(0) // 높은 페어 먼저
  expect(compareHands(h("Kc Kd 9h 9s 3d"), h("Kh Ks 9c 9d 2c"))).toBeGreaterThan(0) // 키커
  expect(compareHands(h("Kc Kd Kh 2s 2d"), h("Qc Qd Qh As Ad"))).toBeGreaterThan(0) // 풀하우스는 트리플 먼저
  expect(compareHands(h("Ac Kd 9h 7s 3d"), h("Ad Kc 9s 7h 2d"))).toBeGreaterThan(0)
})
it("문양은 비교하지 않는다(완전 동점)", () => {
  expect(compareHands(h("Kc Kd 9h 7s 2d"), h("Kh Ks 9c 7d 2c"))).toBe(0)
  expect(h("Kc Kd 9h 7s 2d").value).toBe(h("Kh Ks 9c 7d 2c").value)
})
it("value 순서 = compareHands 순서", () => { /* 무작위 5장 손 500쌍에서 sign(a.value-b.value) === sign(compareHands(a,b)) */ })
it("generatePokerRound: 16 + 3 장 모두 다르고 같은 시드면 같다", () => { /* 200 시드 */ })
it("bestPicks: 120 조합 중 최고, 동급 자리 모두", () => {
  // board 에 Ah Ad 가 자리 0, 1 에 있고 shared 가 Ac Ks Kd 이면 최고는 포카드… 이런 고정 판 하나로 hand.category 와 picks 포함 확인
})
it("roundWinners: 최고 모두, 두 자리 아니면 제외, 아무도 없으면 []", () => {
  // 고정 판에서 a=[0,1](포카드), b=[0,1](같음), c=[2,3](낮음), d=null, e=[5] → ["a","b"]
  // 모두 null → []
  // 한 명만(키 하나) → 그 사람 손이 bestPicks 의 hand 와 같은 value 일 때만 [id]
})
it("pokerTimeline/pokerPhaseAt", () => {
  expect(pokerTimeline()).toEqual({ leadMs: 5000, memorizeMs: 20000, pickAtMs: 25000 })
  expect(pokerPhaseAt(0)).toEqual({ kind: "intro" })
  expect(pokerPhaseAt(2100)).toEqual({ kind: "count", n: 3 })
  expect(pokerPhaseAt(5000)).toEqual({ kind: "memorize", secondsLeft: 20 })
  expect(pokerPhaseAt(24500)).toEqual({ kind: "memorize", secondsLeft: 1 })
  expect(pokerPhaseAt(25000)).toEqual({ kind: "pick" })
})
```

- [ ] **Step 2: Run** `npx vitest run lib/game/memory-poker` — Expected: FAIL (module not found)

- [ ] **Step 3: Implement `lib/game/memory-poker.ts`**

`ranks` 비교 순서(길이 5, 남는 칸 0): 스트레이트·스트레이트 플러시 `[high]`(휠은 5), 포카드 `[quad, kicker]`, 풀하우스 `[trips, pair]`, 플러시·하이카드 5장 내림차순, 트리플 `[trips, k1, k2]`, 투페어 `[highPair, lowPair, kicker]`, 원페어 `[pair, k1, k2, k3]`.
`value = category * 16**5 + ranks[0]*16**4 + ranks[1]*16**3 + ranks[2]*16**2 + ranks[3]*16 + ranks[4]` — **SQL `_poker_hand_value` 와 정확히 같은 식**(Task 4 가 같은 값을 만든다).
라벨: `"{r} 하이카드" | "{r} 원페어" | "{r1}·{r2} 투페어" | "{r} 트리플" | "{r} 스트레이트" | "{r} 플러시" | "{r}·{r2} 풀하우스" | "{r} 포카드" | "{r} 스트레이트 플러시" | "로열 플러시"` ({r} 은 `A K Q J 10 9 …`).
`roundWinners`: 키가 하나뿐이면 연습 규칙(`bestPicks(round).hand.value` 와 같을 때만 승), 아니면 유효한 손의 최댓값과 같은 사람 모두. `mulberry32` 는 `lib/game/cube-count` 것을 재사용.
`pokerPhaseAt`: `ms < lead-3000` intro, `ms < lead` count(`ceil((lead-ms)/1000)`), `ms < lead+memorize` memorize(`ceil((pickAt-ms)/1000)`), 그 뒤 pick.

- [ ] **Step 4: Run** `npx vitest run lib/game/memory-poker` — Expected: PASS
- [ ] **Step 5: Commit** — 건너뜀(Global Constraints)

---

### Task 2: 카드·판 컴포넌트

**Files:**
- Create: `app/game/memory-poker/_components/playing-card.tsx`
- Create: `app/game/memory-poker/_components/poker-board.tsx`

**Interfaces:**
- Consumes: Task 1 `cardLabel`, `Card`
- Produces:
  - `PlayingCard({ card, faceDown?, size?: "sm" | "md" | "lg", className? })` — 이미지 없이 그린다: 흰 바탕, 왼쪽 위·가운데 숫자와 문양, ♥♦ 빨강, 뒷면은 무늬 하나. 비율 5:7.
  - `PokerBoard({ cards: (Card | null)[] /* 16, null = 뒷면 */, picked?: number[], onPick?: (pos: number) => void, highlight?: number[], marks?: Record<number, ReactNode>, reserve?: string })` — 4×4. `picked` 자리엔 말(원형 토큰), `highlight` 자리엔 테두리(가장 좋은 두 자리 표시용), `marks` 는 자리별 작은 배지(공개 화면에서 고른 사람 수/이름). 만국기 `FlagGrid` 처럼 화면 높이에 맞춰 폭을 줄인다.
  - `SharedCards({ cards: Card[] | null })` — 공유 카드 3장(없으면 뒷면 3장).

- [ ] **Step 1:** 위 세 컴포넌트를 구현한다(시각 디자인은 구현자 판단, 다크 무대 배경 `bg-[radial-gradient(...#1e293b...#0b1220...)]` 위에서 잘 보이게).
- [ ] **Step 2: Run** `npx tsc --noEmit -p .` 와 `npx eslint app/game/memory-poker` — Expected: 오류 없음
- [ ] **Step 3: Commit** — 건너뜀

---

### Task 3: 로컬 게임 페이지와 메뉴 반영

**Files:**
- Create: `app/game/memory-poker/page.tsx`
- Modify: `components/app-sidebar.tsx`, `components/search-dialog.tsx`, `app/page.tsx`, `CLAUDE.md`

**Interfaces:**
- Consumes: Task 1 전부, Task 2 컴포넌트, `app/game/_party/online-card.tsx` `OnlineCard({ game: "poker", basePath: "/game/memory-poker" })`(Task 4 에서 `PartyGameId` 에 `"poker"` 가 추가됨 — Task 3 을 먼저 하면 `PartyGameId` 에 `"poker"` 를 이 Task 에서 추가)
- Produces: 라우트 `/game/memory-poker`, localStorage `game-memory-poker` = `{ players: { id: string; name: string }[] }`

- [ ] **Step 1:** 만국기 로컬 페이지(`app/game/flags/page.tsx`)와 같은 틀로 구현. 단계: `setup → memorize(3·2·1 후 16장 앞면, 남은 초) → shared(뒤집힌 판 + 공유 카드 3장, "고르기 시작") → pass(여럿이면 넘겨주기) → pick(뒤집힌 판에서 두 자리, 다시 누르면 취소, 두 자리여야 "확인") → reveal → 다음 판`. 고르는 순서는 판마다 한 사람씩 돌린다(`pickOrder` 를 `lib/game/flag-memory` 에서 가져와도 됨). 참가자가 없으면 혼자 연습(한 명으로 취급, 연습 규칙). 최대 참가자 12명.
- [ ] **Step 2:** 공개 화면: 판 앞면, 공유 카드, 사람별 행(이름, 고른 두 카드, 족보 라벨, 승자 표시), "가장 좋은 패" = `bestPicks` 의 첫 조합 두 자리 강조와 라벨. 점수표: 사람별 총점과 판별 승(●) 기록, "점수 초기화". 크게 보기(Esc), `OnlineCard`, 게임 방법 카드(규칙 2절 요약).
- [ ] **Step 3:** 메뉴: 제목 "Memory Poker", 설명 "기억 포커 - 16장을 20초 동안 외워 공유 카드와 가장 강한 족보를 만드는 기억력 게임", 경로 `/game/memory-poker`, 아이콘은 lucide 중 적절한 것(예: `Spade`). CLAUDE.md 게임 목록에 26번 항목.
- [ ] **Step 4: Run** `npx tsc --noEmit -p .`, `npx eslint app/game/memory-poker components app/page.tsx`, `npx vitest run lib` — Expected: 오류 없음, 테스트 통과
- [ ] **Step 5: Commit** — 건너뜀

---

### Task 4: 서버 마이그레이션과 클라이언트 API

**Files:**
- Create: `supabase/migrations/20261212000014_party_poker.sql`
- Modify: `lib/game/party/types.ts`, `lib/game/party/api.ts`
- Test: `tests/party/poker.test.ts` (실행은 Task 7)

**Interfaces:**
- Produces (SQL):
  - `party_rooms_game_check` 에 `'poker'` 추가, `party_create_room` 이 `'poker'` 허용(기본 time_limit 30)
  - `_poker_rank(text) → int`, `_poker_hand_value(text[]) → int` (Task 1 `value` 와 같은 식)
  - `party_open_poker_round(p_code text, p_board text[], p_shared text[]) → void`: 진행자만(`not_host`), 방 game = poker(`invalid_game`), 각 코드 `^[2-9TJQKA][shdc]$`, 16 + 3장, 19장 모두 다름(`invalid_puzzle`). `difficulty = 'standard'`, `puzzle = {board, shared}`, `answer = 2`, `max_picks = 2`, `pick_at = now() + 25초`, `deadline = pick_at + time_limit`(0 이면 null), `match_no = room.match_no`.
  - `party_submit_picks` 포커 분기(`puzzle ? 'board'`): 서로 다른 자리 정확히 2개, 각 `^([0-9]|1[0-5])$`(아니면 `invalid_value`), 나머지 검사(시간·마감·현재 라운드)는 기존 그대로. 자리는 `picks` 에 문자열로 저장.
  - `_party_round_view` 포커 분기(참여자, 공개 전): `{ board: p_show and now() < pick_at 이면 board 아니면 null, shared: now() >= pick_at 이면 shared 아니면 null }`. 진행자·전광판·공개 뒤는 전체.
  - `party_reveal` 포커 분기: 답마다 `_poker_hand_value(board[pos1], board[pos2], shared…)`(자리 2개가 아니면 null). 목표값 = 내보내지 않은 참가자가 1명이면 120 조합 최댓값, 아니면 답의 최댓값. 목표값과 같으면 `points = 1, correct = true`, 아니면 0/false. 총점 가산은 기존과 같음(`overtime` 아님). `pick_at` 전 `too_early`.
  - `party_get_my_view` 의 `results` 항목에 `'id'`, `'picks'` 추가(공개 뒤에만 나오므로 안전).
  - 새/바뀐 함수 revoke/grant 를 0012 와 같은 방식으로.
- Produces (TS):
  - `PartyGameId` 에 `"poker"`, `type PokerPuzzle = { board: string[] | null; shared: string[] | null }`
  - `PartyMyView.results` 항목에 `id: string; picks: string[] | null`
  - `partyApi(...).openPokerRound(code: string, round: { board: string[]; shared: string[] }): Promise<void>`
  - 자리 제출은 기존 `submitPicks(roundId, picks: string[])`(자리 번호 문자열)

- [ ] **Step 1: Write `tests/party/poker.test.ts`** (만국기 `tests/party/flag.test.ts` 의 `setup`/`rpc` 패턴, 타임아웃 60초). 고정 판 `BOARD`(자리 0,1 = `Ah Ad`, 자리 2,3 = `Kh Kd`, 자리 4,5 = `2c 3c`, 나머지 겹치지 않는 카드), `SHARED = ["As","Ks","7d"]`:
  - 열기 검사: 15장, 공유 2장, 중복 카드, `"1x"` 형식, 다른 게임 방(`invalid_game`), 참여자 호출(`not_host`) → 모두 거절
  - 공개 범위: 열자마자 참여자 `round.puzzle` = `{ board: BOARD, shared: null }`; `show_puzzle=false` 방은 `{ board: null, shared: null }`; `pick_ms` ≈ 25000
  - 고르기 전 `submit_picks` → `not_open`; `party_reveal` → `too_early`
  - 고르기 시간 뒤(한 번만 대기): 참여자 `round.puzzle` = `{ board: null, shared: SHARED }`; 제출 `["0"]`·`["0","0"]`·`["0","16"]` → `invalid_value`; p1 `["0","1"]`(A 포카드), p2 `["1","0"]`(같은 손), p3 `["2","3"]`(풀하우스 K…), p4 미제출 → 공개 후 points p1=1, p2=1, p3=0, p4 없음, score 누적, 참여자 `results` 에 picks 포함
  - 1인 방(같은 대기 안에서 병렬로 연 방): 최고가 아닌 자리 → 0점, 다른 1인 방에서 최고 자리 → 1점
- [ ] **Step 2: Write the migration** (함수 본문은 0012/0013 의 해당 함수를 복사해 포커 분기 추가)
- [ ] **Step 3: types/api** 수정
- [ ] **Step 4: Run** `npx tsc --noEmit -p .` — Expected: 오류 없음 (마이그레이션 적용·통합 테스트는 Task 7)
- [ ] **Step 5: Commit** — 건너뜀

---

### Task 5: 공용 진행 시계 옮기기

**Files:**
- Create: `app/game/_party/round-clock.ts`
- Modify: `app/game/flags/_components/flag-board.tsx`, `app/game/flags/_components/online-shared.tsx` 및 이를 import 하는 만국기 파일들

**Interfaces:**
- Produces: `useRoundClock(roundId: string | null, elapsedMs: number | null): number | null`, `useReached(key: string | null, ms: number | null | undefined): boolean` — 만국기 파일에 있던 구현을 그대로 옮긴다. 만국기 쪽은 새 위치에서 import.

- [ ] **Step 1:** 옮기고 import 수정
- [ ] **Step 2: Run** `npx tsc --noEmit -p .`, `npx eslint app/game` — Expected: 오류 없음
- [ ] **Step 3: Commit** — 건너뜀

---

### Task 6: 온라인 세 화면

**Files:**
- Create: `app/game/memory-poker/_components/poker-host-room.tsx`, `poker-participant-room.tsx`, `poker-display-room.tsx`, `online-shared.tsx`(BASE_PATH, 시간 제한 목록 `[0, 20, 30, 45, 60]`, 점수표)
- Create: `app/game/memory-poker/[code]/page.tsx`, `[code]/host/page.tsx`, `[code]/display/page.tsx` (만국기 라우트와 같은 얇은 래퍼)

**Interfaces:**
- Consumes: Task 1(`generatePokerRound`, `pokerPhaseAt`, `handOf`, `bestPicks`, `roundWinners` 는 표시용), Task 2 컴포넌트, Task 4 `openPokerRound`/`submitPicks`/`PokerPuzzle`/`results.picks`, Task 5 시계, 기존 `NameDialog`, `CopyRow`, `usePolling`, `useRoomEvents(..., "party")`, `useRemainingSeconds`, `partyPollInterval`, `isFatalPartyError`
- 각 화면은 만국기의 같은 화면(`app/game/flags/_components/flag-*-room.tsx`)을 본뜬다. 차이:
  - 진행 단계는 `pokerPhaseAt(useRoundClock(...))`. 암기 중: 진행자·전광판은 16장 앞면, 휴대폰은 `puzzle.board` 가 있으면 앞면 아니면 "큰 화면의 카드를 외우세요".
  - 고르기: 진행자·전광판은 뒤집힌 판 + 공유 카드 + 제출 수/남은 초. 휴대폰은 뒤집힌 판(`cards` 는 전부 null — `board` 를 받아 두었더라도 쓰지 않는다) + 공유 카드, 두 자리 고르면 "제출", 마감 전 다시 제출 가능. 고르기 시간이 되면 `pick_ms` 뒤에 새로 불러와 공유 카드를 받는다.
  - 공개: 판 앞면, 사람별 고른 두 카드·족보 라벨(`handOf`)·승자, 가장 좋은 두 자리(`bestPicks`). 휴대폰은 내 족보와 승자 목록(`results`), 점수 순위.
  - 진행자: "다음 판 시작"(`openPokerRound(code, generatePokerRound())`), 모두 제출 또는 마감 시 자동 공개(만국기와 같은 방식), 설정(휴대폰에도 카드 보여주기 / 고르기 제한 시간), 링크·QR, 내보내기, 점수 초기화. 판 수 제한·연장전·기록(history) 없음.
- [ ] **Step 1:** 세 화면과 라우트 구현
- [ ] **Step 2: Run** `npx tsc --noEmit -p .`, `npx eslint app/game`, `npm run build` — Expected: 오류 없음, 라우트 `/game/memory-poker/[code]`, `/host`, `/display` 생성
- [ ] **Step 3: Commit** — 건너뜀

---

### Task 7: 실서버 적용과 통합 테스트

**Files:**
- Modify: `CLAUDE.md`(party 설명: game `poker`, 마이그레이션 0014, 포커 판정)

- [ ] **Step 1: Apply** `npm run db:push -- --yes` — Expected: `Applying migration 20261212000014_party_poker.sql...` 와 `Finished supabase db push.` (막히면 사용자에게 승인 요청)
- [ ] **Step 2: Run** `npx vitest run tests/party` — Expected: 기존 party·flag 테스트와 poker 테스트 모두 통과
- [ ] **Step 3: Run** `npx vitest run lib`, `npx eslint app/game lib/game tests/party`, `npm run build` — Expected: 모두 통과
- [ ] **Step 4:** CLAUDE.md 갱신
