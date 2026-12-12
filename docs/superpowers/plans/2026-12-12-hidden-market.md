# 숨은 규칙 거래소 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 게임 메뉴에 온라인 방 전용 주식 게임 "숨은 규칙 거래소"(`/game/hidden-market`, 게임 id `stock`)를 추가한다.

**Architecture:** 규칙 생성·주가 계산·단계별 규칙 글은 TS 순수 모듈 `lib/game/hidden-market.ts`. 진행자 브라우저가 규칙을 만들어 서버에 저장하고, 라운드가 끝나면 서버에서 입력을 받아 새 주가를 계산해 보낸다(A안). 서버(Supabase, 마이그레이션 `…0019`)는 방 생명주기를 기존 `party_*`로 처리하고, 이 게임의 상태·거래 검사·가리기·순위를 security-definer RPC로 맡는다.

**Tech Stack:** Next.js 16 App Router, React 19, TypeScript, Tailwind v4 + shadcn(new-york), Supabase(Postgres RPC, Realtime Broadcast), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-12-hidden-market-design.md`

## Global Constraints

- 종목 7개, 시작가 10,000원, 최저가 100원, 가격은 10원 단위 정수, 상한 1,000,000,000원.
- 시작 현금 100,000원. 거래는 현재가·1주 단위, 수량 제한 없음(현금·보유 안에서), 참가자마다 **2초에 한 번**(성공한 거래만 침), 횟수 상한 없음.
- 매수량·매도량은 실제로 사고판 수량 전부(같은 라운드에 사고팔아도 둘 다 늘어남).
- 라운드 8 / 12(기본) / 16, 라운드 시간 60 / 90 / 120(기본) / 180초. 단계 라운드: 8→2·4·6·7, 12→3·6·9·10, 16→4·8·12·14.
- 시크릿: 한 게임에 한 번, 라운드 t에 가려짐 = t−1 또는 t−2 라운드에 그 종목에 쓴 시크릿이 있음. 마지막 라운드에는 못 씀. 가려진 기록은 게임이 끝날 때까지 가림, 끝나면 전부 공개. 시크릿 라운드에는 총자산 금액(본인 것 포함)을 숨기고 순위만.
- 거래 때는 Broadcast·`state_version`을 건드리지 않는다. 알림은 시작·마감·라운드 전환·종료·설정 변경 때만.
- 새 테이블은 RLS on, 정책 없음. 쓰기·읽기는 security-definer RPC만.
- 게임 시작 뒤 새 참가자 거부(`game_started`), 재접속은 허용. 내보낸 참가자는 순위에서 빠지고 보유는 보유 총량에 남음.
- 화면 문구는 한국어. shadcn 컴포넌트 사용, 차트 라이브러리 추가 금지(작은 SVG).
- 회사 이름·게임 이름은 방송 것을 쓰지 않는다.
- `tests/party/`는 원격 Supabase에 실제 데이터를 만든다: 방은 반드시 `createPartyRoom`(`tests/party/helpers.ts`)으로 만든다.
- 원격 DB 적용(`npm run db:push -- --yes`)은 사용자 승인 후에만.

## Review Focus

1. **숨은 정보 새기**: 참가자·전광판 응답에 아직 안 열린 규칙 글, 규칙 원본, 가려진 종목의 가격·지난 기록·매매 현황, 시크릿 라운드의 자산 금액이 하나라도 들어 있으면 안 된다 → Task 3 통합 테스트 `숨은 정보는 응답에 없다`, Task 2 `단계 글에 안 열린 칸 글자가 없다`.
2. **라운드 경계**: 마감과 거의 동시에 들어온 거래, 진행자 새로고침으로 같은 라운드 정산이 두 번 오는 경우 → Task 3 `마감 뒤 거래 거부`, `같은 라운드 정산은 한 번만`.
3. **진행자 화면 재시작**: 마감이 지난 상태로 진행자 화면을 다시 열면 바로 정산해 이어 가야 한다 → Task 4 `runSettlement` 테스트(이미 마감된 라운드도 처리), Task 6 effect.
4. **큰 숫자**: 가격 폭등으로 보유×가격이 int 범위를 넘는 경우 → SQL은 현금·자산을 `bigint`로, Task 3 `큰 가격에서도 자산 계산`.
5. **참가자 변화**: 시작 뒤 참여 시도, 내보낸 참가자의 순위·보유 총량 → Task 3 `시작 뒤 새 참여는 거부, 재접속은 된다`, `내보낸 참가자는 순위에서 빠지고 보유는 남는다`.

---

### Task 1: 주가 규칙 엔진

**Files:**
- Create: `lib/game/hidden-market.ts`
- Test: `lib/game/hidden-market.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const STOCK_COUNT = 7, START_PRICE = 10_000, START_CASH = 100_000, MIN_PRICE = 100, MAX_PRICE = 1_000_000_000, TRADE_COOLDOWN_MS = 2000
  export const ROUND_OPTIONS = [8, 12, 16] as const
  export const ROUND_SECS_OPTIONS = [60, 90, 120, 180] as const
  export const REVEAL_ROUNDS: Record<8 | 12 | 16, number[]>   // {8:[2,4,6,7], 12:[3,6,9,10], 16:[4,8,12,14]}
  export function stageAt(round: number, revealRounds: number[]): number   // revealRounds 중 ≤ round 인 개수(0..4)
  export type Rule =
    | { kind: "breadth"; up: number; upPct: number; down: number; downPct: number }
    | { kind: "follow"; target: number; pct: number; inverse: boolean }
    | { kind: "holdChange"; target: number; perShare: number; follow: boolean }
    | { kind: "pattern"; shape: string; steps: number[] }
    | { kind: "secret"; target: number; pct: number; won: number }
    | { kind: "buyCompare"; target: number; up: number; down: number }
    | { kind: "holdRange"; min: number; max: number; won: number }
    | { kind: "sellPressure"; target: number; downPct: number; upPct: number }
    | { kind: "priceBand"; level: number; downPct: number; upPct: number }
  export type RuleKind = Rule["kind"]
  export type RoundInput = { round: number; prev: number[]; prices: number[]; buy: number[]; sell: number[]; hold: number[]; hiddenNext: boolean[] }
  export function applyChange(price: number, change: { pct?: number; won?: number }): number
  export function nextPrice(rule: Rule, self: number, input: RoundInput): number
  export function nextPrices(rules: Rule[], input: RoundInput): number[]
  ```
  퍼센트는 정수 퍼센트(13 = +13%), 원은 정수. 1라운드 입력은 `prev = prices`.

- [ ] **Step 1: Write the failing tests** (`describe("applyChange")`, `describe("nextPrice")`, `describe("nextPrices")`, `describe("stageAt")`)

  ```ts
  expect(applyChange(10000, { pct: 13 })).toBe(11300)
  expect(applyChange(10000, { pct: -10 })).toBe(9000)
  expect(applyChange(10010, { pct: 5 })).toBe(10510)          // 10원 단위 반올림
  expect(applyChange(155, { pct: -50 })).toBe(100)            // 최저가
  expect(applyChange(300, { won: -1000 })).toBe(100)
  expect(applyChange(999_999_000, { pct: 50 })).toBe(1_000_000_000) // 상한
  // input(): 7종목 모두 10000, prev = prices, 거래 0, hiddenNext 모두 false 인 기본값을 덮어쓰는 테스트 도우미
  // at(i, v, fill = 0): i 번째만 v 이고 나머지는 fill 인 길이 7 배열(테스트 도우미)
  // breadth: 자기 제외 오른 종목이 up 개 이상이면 +upPct, 아니면 내린 종목이 down 개 이상이면 −downPct, 둘 다 아니면 그대로
  expect(nextPrice({ kind: "breadth", up: 4, upPct: 20, down: 4, downPct: 10 }, 0, input({ prev: [10000,9000,9000,9000,9000,10000,10000] }))).toBe(12000)
  expect(nextPrice({ kind: "breadth", up: 4, upPct: 20, down: 4, downPct: 10 }, 0, input({ prev: [10000,11000,11000,11000,11000,10000,10000] }))).toBe(9000)
  expect(nextPrice({ kind: "breadth", up: 4, upPct: 20, down: 4, downPct: 10 }, 0, input())).toBe(10000)
  // follow: 1라운드(prev = prices)는 "오르지 않음"
  expect(nextPrice({ kind: "follow", target: 1, pct: 10, inverse: false }, 0, input())).toBe(9000)
  expect(nextPrice({ kind: "follow", target: 1, pct: 10, inverse: true }, 0, input())).toBe(11000)
  // holdChange: 늘어난(산−판) 만큼 주당 −perShare (follow=true 면 부호 반대)
  expect(nextPrice({ kind: "holdChange", target: 2, perShare: 200, follow: false }, 0, input({ buy: at(2, 7), sell: at(2, 2) }))).toBe(9000)
  expect(nextPrice({ kind: "holdChange", target: 2, perShare: 200, follow: true }, 0, input({ buy: at(2, 7), sell: at(2, 2) }))).toBe(11000)
  // pattern: steps[(round−1) % length]
  expect(nextPrice({ kind: "pattern", shape: "산", steps: [20, -10, -10] }, 0, input({ round: 4 }))).toBe(12000)
  // secret: hiddenNext[target] 면 +pct%, 아니면 −won
  expect(nextPrice({ kind: "secret", target: 3, pct: 13, won: 1000 }, 0, input({ hiddenNext: at(3, true, false) }))).toBe(11300)
  expect(nextPrice({ kind: "secret", target: 3, pct: 13, won: 1000 }, 0, input())).toBe(9000)
  // buyCompare: 같으면 하락
  expect(nextPrice({ kind: "buyCompare", target: 1, up: 1400, down: 700 }, 0, input({ buy: [3,3,0,0,0,0,0] }))).toBe(9300)
  // holdRange: 경계 포함
  expect(nextPrice({ kind: "holdRange", min: 10, max: 30, won: 1500 }, 0, input({ hold: at(0, 30) }))).toBe(11500)
  expect(nextPrice({ kind: "holdRange", min: 10, max: 30, won: 1500 }, 0, input({ hold: at(0, 31) }))).toBe(8500)
  // sellPressure: 같으면 상승
  expect(nextPrice({ kind: "sellPressure", target: 1, downPct: 15, upPct: 5 }, 0, input({ buy: at(1, 4), sell: at(1, 4) }))).toBe(10500)
  // priceBand: 경계 이상이면 하락
  expect(nextPrice({ kind: "priceBand", level: 10000, downPct: 12, upPct: 8 }, 0, input())).toBe(8800)
  ```
  `test("nextPrices 는 동시에 계산한다")`: 종목 1은 이번에 오르는 규칙(pattern +20%)이고 종목 0은 종목 1을 따라가는 규칙(follow)일 때, 입력에서 종목 1이 오르지 않았으므로 종목 0은 −pct. `stageAt(2,[3,6,9,10])===0`, `stageAt(3,…)===1`, `stageAt(10,…)===4`, `stageAt(12,…)===4`.

- [ ] **Step 2: Run to verify failure** — Run: `npx vitest run lib/game/hidden-market` · Expected: FAIL(모듈 없음)
- [ ] **Step 3: Implement** the Interfaces in `lib/game/hidden-market.ts`. `applyChange`: pct면 `Math.round(price * (100 + pct) / 1000) * 10`, won이면 `price + won`, 그다음 `[MIN_PRICE, MAX_PRICE]`로 자름.
- [ ] **Step 4: Run to verify pass** — Run: `npx vitest run lib/game/hidden-market` · Expected: PASS
- [ ] **Step 5: Commit** — `git add lib/game/hidden-market.ts lib/game/hidden-market.test.ts && git commit -m "숨은 규칙 거래소: 주가 규칙 엔진"`

### Task 2: 규칙 생성과 단계별 규칙 글

**Files:**
- Modify: `lib/game/hidden-market.ts`
- Test: `lib/game/hidden-market.test.ts`

**Interfaces:**
- Consumes: Task 1의 `Rule`, `nextPrices`, 상수.
- Produces:
  ```ts
  export const COMPANY_NAMES: string[]                       // 가상의 회사 이름 14개 이상, 각 2~6자, 방송 이름 금지
  export const PATTERN_SHAPES: { name: string; steps: number[] }[]  // 지그재그·계단·산·골짜기·W·M 등, 길이 3~6
  export type Piece = { text: string; stage?: number }       // stage 가 있으면 칸(0..4), 없으면 고정 글자
  export type Segment = { t: string; k?: "hidden" | "next" } // 화면용. hidden/next 는 t === ""
  export function ruleSource(rule: Rule, self: number, companies: string[]): Piece[]   // stage 없이(칸은 stage: 0 으로) 만든 원문
  export function assignStages(sources: Piece[][], random?: () => number): Piece[][]
  export function ruleTextsByStage(sources: Piece[][]): Segment[][][]   // [stage 0..4][stock 0..6]
  export function fullRuleText(pieces: Piece[]): string
  export type Market = { companies: string[]; rules: Rule[]; ruleTexts: Segment[][][] }
  export function generateMarket(players: number, random?: () => number): Market
  export function simulateNoTrade(rules: Rule[], rounds: number): number[]  // 거래 없이 rounds 라운드 뒤 가격
  ```
  숫자 범위: 퍼센트 5~25(정수), 원 단위 500~2,000(100원 단위), 주당 단가 100~300(10원 단위), breadth `up`·`down` 3~5, priceBand `level` 12,000~20,000(1,000원 단위), holdRange `min = round(n × U[1,2])`, `max = min + round(n × U[2,4])`(n = 참가자 수, 최소 1).

- [ ] **Step 1: Write the failing tests** (`describe("generateMarket")`, `describe("규칙 글")`). 시드 PRNG(mulberry32)는 테스트 파일 안에 둔다.
  - `test("회사 7개, 서로 다른 틀 7개, 대상 종목 조건")`: 200번 생성. `companies`는 서로 다른 7개이고 모두 `COMPANY_NAMES` 안. `rules`의 kind 7개 서로 다름. `follow`·`secret`·`buyCompare`·`sellPressure`의 `target`은 자신이 아님. 모든 target 0..6. 숫자는 위 범위 안.
  - `test("holdRange 구간은 참가자 수에 비례")`: n=5 → `min ≥ 5`, `max ≤ 5 * 6`. n=8 → `min ≥ 8`, `max ≤ 48`.
  - `test("거래가 없어도 망가지지 않는다")`: 200번 생성, `simulateNoTrade(rules, 12)` 결과가 최저가에 붙은 종목 4개 이하, `START_PRICE * 100` 초과 없음.
  - `test("원문이 자연스러운 문장")`: `fullRuleText(ruleSource({ kind: "follow", target: 1, pct: 10, inverse: false }, 0, NAMES))` === `` `${NAMES[1]}의 가격이 지난번에 올랐으면 +10%, 그렇지 않으면 -10%` ``. `secret`·`holdRange`도 각각 한 문장씩 정확히 비교(문구는 스펙 §4.2 표의 예시와 같은 형태).
  - `test("단계 글에 안 열린 칸 글자가 없다")`: 생성한 market의 `ruleTexts[s]`에서 stage > s 인 칸의 원문 글자는 어떤 `Segment.t`에도 없다(원문 칸 글자를 따로 모아 비교). stage == s+1 칸은 `k === "next"`, 그보다 큰 칸은 `k === "hidden"`.
  - `test("단계 분배")`: 단계 0에서 모든 규칙이 빈칸을 하나 이상 가짐, 단계 1~4 각각 적어도 한 칸이 새로 열림, 단계 4에는 hidden/next 없음, 단계 0에 보이는 칸은 전체 칸의 25~45%.
  - `test("그래프 모양 규칙은 마지막 단계에 변동 수열을 보여 준다")`: pattern 규칙 원문에 수열 글자("+20% → -10% → …" 형태) 칸이 있고 그 칸의 stage는 4.
- [ ] **Step 2: Run to verify failure** — Run: `npx vitest run lib/game/hidden-market` · Expected: 새 테스트 FAIL
- [ ] **Step 3: Implement.** `generateMarket`: kind 9개 중 7개를 섞어 고르고 종목에 하나씩, 숫자를 범위에서 뽑고, `simulateNoTrade` 조건을 못 넘으면 최대 50번 다시 뽑는다(그래도 안 되면 마지막 것). 이름 7개를 섞어 고른다. `assignStages`: 칸 목록을 섞어 약 1/3을 0, 나머지를 1~4에 고루 나누되 규칙마다 적어도 한 칸은 ≥1, 각 단계 ≥1칸, pattern 수열 칸은 4. `ruleTextsByStage`: 고정 글자는 그대로, 칸은 stage ≤ s면 글자, s+1이면 `{t:"",k:"next"}`, 나머지는 `{t:"",k:"hidden"}`.
- [ ] **Step 4: Run to verify pass** — Run: `npx vitest run lib/game/hidden-market` · Expected: PASS
- [ ] **Step 5: Commit** — `git commit -am "숨은 규칙 거래소: 규칙 생성과 단계별 규칙 글"`

### Task 3: 서버(마이그레이션 0019)와 통합 테스트

**Files:**
- Create: `supabase/migrations/20261212000019_party_stock.sql`
- Create: `tests/party/hidden-market.test.ts`

**Interfaces:**
- Consumes: 기존 `_party_room_by_code`, `_party_require_host`, `_party_is_host`, `_party_can_view`, `_party_participant_for`, `_party_bump`, `_party_notify`, `_require_uid`, `party_*` 테이블. 최신 `party_create_room`(0014), `party_list_rooms`(0017).
- Produces (테이블):
  - `party_rooms.game` check에 `'stock'` 추가.
  - `stock_games(room_id pk → party_rooms on delete cascade, status text 'lobby'|'playing'|'ended' default 'lobby', rounds int default 12 check in (8,12,16), round_secs int default 120 check in (60,90,120,180), reveal_rounds int[], companies text[], rules jsonb, rule_texts jsonb, round int default 0, deadline timestamptz, started_at, ended_at)`
  - `stock_prices(room_id, round int, prices int[] /*7*/, pk(room_id, round))` — 라운드 r 동안의 가격, 마지막엔 r = rounds+1(최종가)
  - `stock_accounts(participant_id pk → party_participants on delete cascade, room_id, cash bigint, holdings int[] /*7*/, last_trade_at timestamptz, secret_round int, secret_stock int)`
  - `stock_trades(id bigserial pk, room_id, round int, participant_id, stock smallint, side text 'buy'|'sell', qty int > 0, price int, created_at default now())`
  - `stock_round_stats(room_id, round int, buy int[], sell int[], hold int[], pk(room_id, round))` — 정산 때 라운드 r 매매 집계와 라운드 끝 보유 총량(내보낸 참가자 포함)
  - `stock_assets(room_id, round int, participant_id, assets bigint, pk(room_id, round, participant_id))` — 정산 때 `P_{r+1}`로 잰 자산(라운드 r+1 순위용)
- Produces (RPC, 모두 security definer, `p_code` 첫 인자):
  - `party_create_room` 교체: `'stock'` 허용, stock이면 `stock_games` 기본 행도 넣는다.
  - 트리거 `stock_block_late_join` (BEFORE INSERT on `party_participants`): 그 방 `stock_games.status <> 'lobby'`면 `game_started`.
  - `party_list_rooms` 교체: `playing`이 stock 방은 `status = 'playing'`, `round_number`는 `coalesce(rd.number, sg.round)`.
  - `stock_configure(p_code, p_rounds int, p_round_secs int) → void` 진행자, lobby만(아니면 `game_started`), 값 검사 `invalid_settings`, bump+notify `stock_settings`.
  - `stock_start(p_code, p_companies text[], p_rules jsonb, p_rule_texts jsonb) → void` 진행자, lobby만. 검사(`invalid_puzzle`): 회사 7개 서로 다름·1~12자, rules 배열 7, rule_texts 배열 5×7. 내보내지 않은 참가자 1명 이상(`invalid_participants`). reveal_rounds는 서버가 rounds로 정한다. 1라운드 가격(10000×7), 계좌(100000, 0×7), round=1, deadline=now()+round_secs, status playing. bump+notify `stock_started`.
  - `stock_trade(p_code, p_stock int, p_qty int) → jsonb` 참가자. `p_qty > 0` 매수, `< 0` 매도. 성공 `{ok:true, cash, holdings, cooldown_ms: 2000}`, 실패 `{ok:false, reason, cooldown_ms}` reason ∈ `closed`(playing 아님·마감 지남) `too_soon` `no_cash` `no_shares` `invalid`. 게임 행 `for share` → 마감 검사 → 계좌 `for update` → `clock_timestamp() - last_trade_at < 2s`면 too_soon → 체결, 거래 기록, `last_trade_at = clock_timestamp()`. bump·notify 없음(활동 시각만 1분에 한 번 갱신 가능).
  - `stock_use_secret(p_code, p_stock int) → jsonb` 참가자. `{ok:true}` 또는 `{ok:false, reason}` reason ∈ `used` `last_round` `closed` `invalid`. 알림 없음.
  - `stock_close_round(p_code, p_round int) → void` 진행자. 현재 라운드이고 마감 전이면 `deadline = now()`, bump+notify `stock_closing`. 그 밖엔 아무것도 안 함.
  - `stock_get_settle_input(p_code, p_round int) → jsonb` 진행자. 마감 전이면 `too_early`. `{round, prev, prices, buy, sell, hold, hidden_next}`(라운드 r 집계: buy·sell = 거래 수량 합, hold = 현재 전체 계좌 보유 합, hidden_next = 라운드 r+1 가려짐).
  - `stock_settle_round(p_code, p_round int, p_prices int[]) → void` 진행자. 게임 행 `for update`. 현재 라운드가 아니거나 playing이 아니면 그냥 반환(중복 무시). 마감 전이면 `too_early`. 가격 7개·100~1e9 아니면 `invalid_puzzle`. stats(r), prices(r+1), assets(r) 저장. r = rounds면 status ended·ended_at, 아니면 round+1·새 deadline. bump+notify `stock_round`.
  - `stock_get_board_view(p_code, p_known_version int default null) → jsonb` 진행자·전광판(`_party_can_view`)·참가자. 버전 같으면 `{changed:false, version}`.
  - `stock_get_host_view(p_code) → jsonb` 진행자. 버전 단축 없음(실시간 매매 현황 때문).
  - `stock_get_my_view(p_code) → jsonb` 누구나(방 멤버가 아니면 joined false).
  - 가리기 도우미 `_stock_hidden(p_room_id uuid, p_stock int, p_round int) → boolean` = 그 방 계좌 중 `secret_stock = p_stock and secret_round in (p_round-1, p_round-2)`.
- Produces (응답 모양 — Task 4가 TS 타입으로 옮긴다):
  ```
  board = { status, rounds, round_secs, round, remaining_ms|null, closed, reveal_rounds, stage,
            companies|null, rule_texts: Segment[7]|null  /* 현재 단계, 끝나면 4단계 */,
            history: [{round, prices:[int|null ×7]}]      /* 1..현재(끝나면 1..rounds+1). 가려짐 → null(끝나면 공개) */,
            stats: [{round, buy, sell, hold}]              /* 정산된 라운드. 라운드 r 값은 _stock_hidden(j, r+1)이면 null(끝나면 공개) */,
            hidden: [bool ×7]                              /* 현재 라운드 가려짐(끝나면 모두 false) */,
            standings: [{id, name, rank, assets|null}]     /* 내보낸 참가자 제외. 최신 stock_assets 기준(1라운드는 모두 100000), 동점 같은 순위(1,1,3). hidden 중 하나라도 true 면 assets null */,
            participants: [{id, name}], final: bool }
  board view = { changed:true, version, room:{code, listed, max_participants}, board }
  host view  = board view + { host: { rules|null, rule_texts_all|null, prices:[{round, prices}] /* 가림 없음 */,
               live:{buy:[×7], sell:[×7]} /* 현재 라운드 */, accounts:[{id, name, kicked, cash, holdings, assets, secret:{round, stock}|null}] } }
  my view    = { joined, kicked, participant:{id,name}|null, board|null,
               me:{cash, holdings, assets|null, rank|null, secret:{round, stock}|null, cooldown_ms}|null }
  ```

- [ ] **Step 1: Write the failing integration tests** `tests/party/hidden-market.test.ts` (헤더 주석: 원격 Supabase에 실제 데이터, 방은 `createPartyRoom`). 도우미: `room(n)` = stock 방 + 참가자 n명(이름 `S1..`), `start(f, rounds=8)` = `stock_configure` 후 고정 회사·규칙·단계 글로 `stock_start`(단계 1 글에만 표식 문자열 `ZZMARK`를 넣는다), `settle(f, prices)` = `stock_close_round` → `stock_settle_round`. 2초 간격은 `sleep(2100)`.
  - `시작 뒤 새 참여는 거부, 재접속은 된다`: 시작 후 새 익명 사용자 join → `game_started`, 기존 참가자 join 다시 → 성공.
  - `거래: 현금·보유·간격 검사`: 1주 매수 성공(cash 90000, holdings[0]=1) → 즉시 또 매수 `too_soon` → 2.1초 뒤 현금 넘는 수량 `no_cash`(간격에 안 침: 곧바로 1주 매수 성공) → 2.1초 뒤 가진 것보다 많이 매도 `no_shares`.
  - `사고팔기 반복은 매수·매도량에 모두 잡힌다`: 3주 매수, 2.1초 뒤 3주 매도 → 마감 후 `stock_get_settle_input`의 buy[0]=3, sell[0]=3, hold[0]=0.
  - `마감 뒤 거래 거부`: `stock_close_round` 후 거래 → `closed`.
  - `같은 라운드 정산은 한 번만`: 같은 라운드에 `stock_settle_round`를 다른 가격으로 두 번 → 두 번째는 무시(2라운드 가격 = 첫 번째 값, 현재 라운드 2).
  - `마감 전 정산·입력 요청은 too_early`.
  - `숨은 정보는 응답에 없다`: 1라운드에 참가자·전광판 응답 JSON 문자열에 `ZZMARK`와 `"rules"` 키가 없음 → 정산해 2라운드(8라운드 방, 단계 1)가 되면 `ZZMARK`가 보임. 진행자 응답에는 처음부터 rules 있음.
  - `시크릿: 두 라운드 가리고, 기록은 끝날 때까지 가린다`: 1라운드에 S1이 종목 2에 시크릿 → 2·3라운드에 board.hidden[2] true, history의 그 라운드 prices[2] null, standings assets null, 내 화면 me.assets null, rank는 있음. 4라운드에 hidden[2] false, 현재 가격 보임, history 2·3라운드 prices[2]는 여전히 null, stats 1·2라운드 종목 2는 null. 진행자 host.prices에는 값이 있음. 다시 쓰면 `used`.
  - `같은 라운드에 같은 종목 시크릿 둘은 효과 한 번`: S1·S2가 같은 라운드에 종목 4 → 둘 다 ok, 둘 다 다시 쓰면 `used`, 가려지는 라운드는 2·3뿐.
  - `마지막 라운드 시크릿 거부와 최종 결과`: 8라운드 방을 끝까지 정산 → 8라운드에서 시크릿 `last_round`, 정산 후 status ended·final true, history 1..9 모두 값(가려졌던 것 포함), standings assets = cash + Σ보유×최종가, 동점 같은 순위.
  - `큰 가격에서도 자산 계산`: 가격을 1e9 근처로 정산한 뒤 보유가 있는 참가자의 assets가 정확(bigint).
  - `내보낸 참가자는 순위에서 빠지고 보유는 남는다`: S2가 2주 산 뒤 내보내기 → standings에 S2 없음, 다음 입력의 hold[0]에 S2 보유 포함.
- [ ] **Step 2: Write the migration** with the Interfaces above. 최신 함수 본문(`party_create_room` 0014, `party_list_rooms` 0017)을 복사해 고친다. 가리기·순위·응답 조립은 도우미 함수로 나눈다(`_stock_board(r party_rooms, p_reveal_all boolean)` 등, 이름은 자유).
- [ ] **Step 3: Verify the migration locally** — 이번 세션에서 쓰던 방식대로 일회용 Postgres 컨테이너(stub: auth.uid 테이블, realtime.send, `_remaining_ms`, `_new_code`/`_require_uid`/`_cube_total`, app_config)에 0010~0019를 적용하고, psql로 방 만들기 → 시작 → 거래 → 정산 → 조회를 한 번 돌린다. Expected: 오류 없이 적용, 조회 JSON에 위 키가 있음.
- [ ] **Step 4: STOP — 원격 적용은 사용자 승인 후** `npm run db:push -- --yes`.
- [ ] **Step 5: Run integration tests** — Run: `npx vitest run tests/party/hidden-market` · Expected: 모두 PASS. 그다음 `npx vitest run tests/party` 전체 PASS(기존 테스트 회귀 없음).
- [ ] **Step 6: Commit** — `git add supabase/migrations/20261212000019_party_stock.sql tests/party/hidden-market.test.ts && git commit -m "숨은 규칙 거래소: 서버(마이그레이션 0019)"`

### Task 4: 클라이언트 API·타입·정산 진행·표시 도우미

**Files:**
- Modify: `lib/game/party/types.ts`, `lib/game/party/api.ts`
- Create: `lib/game/hidden-market-online.ts`
- Test: `lib/game/hidden-market-online.test.ts`

**Interfaces:**
- Consumes: Task 3 응답 모양, Task 1·2 엔진.
- Produces:
  - `PartyGameId`에 `"stock"`. `PartyErrorCode`·`KNOWN_CODES`·`MESSAGES`에 `game_started`("게임이 이미 시작됐어요").
  - 타입 `MarketBoard`, `MarketBoardView`, `MarketHostView`, `MarketMyView`, `MarketSettleInput`, `TradeResult`, `SecretResult`(Task 3 모양 그대로, `Segment`는 `lib/game/hidden-market`에서).
  - `partyApi`에 메서드: `configureMarket(code, rounds, roundSecs)`, `startMarket(code, market: Market)`, `trade(code, stock, qty)`, `spendSecret(code, stock)`(훅 이름 규칙과 헷갈리지 않게 use로 시작하지 않는다), `closeMarketRound(code, round)`, `getMarketSettleInput(code, round)`, `settleMarketRound(code, round, prices)`, `getMarketBoard(code, known?)`, `getMarketHostView(code)`, `getMarketMyView(code)`.
  - `lib/game/hidden-market-online.ts`:
    ```ts
    export const MARKET_BASE_PATH = "/game/hidden-market"
    export function toRoundInput(input: MarketSettleInput): RoundInput
    export async function runSettlement(api: Pick<PartyApi, "closeMarketRound" | "getMarketSettleInput" | "settleMarketRound">, code: string, round: number, rules: Rule[]): Promise<number[]>
    export function changeOf(history: MarketBoard["history"], stock: number, round: number): { pct: number; since: number } | null  // 현재 가격과 마지막으로 보인 이전 가격 비교, since = 몇 라운드 전
    export function cooldownLeft(lastOkAt: number | null, now: number): number   // ms, 0..TRADE_COOLDOWN_MS
    export function maxBuy(cash: number, price: number): number
    ```
- [ ] **Step 1: Write the failing tests**
  - `runSettlement`: 가짜 api가 호출 순서 `close → input → settle`을 기록하고, settle에 `nextPrices(rules, toRoundInput(input))` 값이 넘어감. 이미 마감된 라운드(close가 아무것도 안 함)도 같은 순서로 처리.
  - `changeOf`: `[{1,[10000…]},{2,[11000…]}]`, stock 0, round 2 → `{pct: 10, since: 1}`. 2·3라운드가 null이고 4라운드가 12000이면 → `{pct: 20, since: 3}`(1라운드 대비). 1라운드 → null. 현재 가격 null → null.
  - `cooldownLeft(null, t) === 0`, `cooldownLeft(1000, 1500) === 1500`, `cooldownLeft(1000, 3500) === 0`.
  - `maxBuy(100000, 10000) === 10`, `maxBuy(9999, 10000) === 0`.
- [ ] **Step 2: Run to verify failure** — `npx vitest run lib/game/hidden-market-online` · Expected: FAIL
- [ ] **Step 3: Implement** types, API 메서드(`trade`·`spendSecret`은 결과 객체를 그대로 반환, `startMarket`은 `{p_companies, p_rules, p_rule_texts}`), 도우미.
- [ ] **Step 4: Run** — `npx vitest run lib` · Expected: 전부 PASS. `npx tsc --noEmit -p .` 오류 없음.
- [ ] **Step 5: Commit** — `git commit -am "숨은 규칙 거래소: 클라이언트 API와 정산 진행"`

### Task 5: 공용 화면 조각과 참가자(휴대폰) 화면

**Files:**
- Create: `app/game/hidden-market/_components/market-online.tsx` (공용: `RuleText`(Segment 렌더, next는 다른 색 빈칸), `RuleList`, `Sparkline`(SVG, null은 끊김), `PriceCell`(가려지면 🔒 비공개), `StandingsList`, `StatsTable`, `formatWon`)
- Create: `app/game/hidden-market/_components/market-participant-room.tsx` (`MarketParticipantPage({ code })`)
- Create: `app/game/hidden-market/[code]/page.tsx`

**Interfaces:**
- Consumes: Task 4 API·타입·도우미, `NameDialog`, `useRoomEvents`(topic prefix `"party"`), `useWakeLock`, `isGoneError`.

- [ ] **Step 1: Build the participant screen** per spec §6 휴대폰: 이름 입력(대기 중 방만), 대기 화면(참가자 이름·"진행자가 시작하면 시작돼요"), 진행 중 상단(라운드 n/N·남은 시간·현금·총자산(null이면 "?")·순위·시크릿 버튼), 탭 `종목 | 규칙 | 지난 라운드`. 종목 줄: 이름·가격(가려지면 비공개)·변동(`changeOf`, since>1이면 "○라운드 전 대비")·보유·수량 입력(−/+ 와 숫자)·"최대"·사기/팔기. 거래 성공하면 응답의 cash/holdings로 즉시 반영, 2초 동안 버튼에 남은 시간(`cooldownLeft`). 실패 문구: closed "이번 라운드 거래가 끝났어요", too_soon "잠시 후에 거래할 수 있어요", no_cash "현금이 부족해요", no_shares "가진 주식이 부족해요". 시크릿: 종목 고르기 Dialog → 확인, 결과 문구(used "이미 시크릿을 썼어요", last_round "마지막 라운드에는 쓸 수 없어요"), 쓴 뒤 "○○에 사용함(n·n+1라운드)". 마감 후(closed) "정산 중…". 끝: 내 최종 자산·순위, 전체 순위, 규칙 원문(4단계 글). 새로고침: Broadcast 이벤트마다 + 진행 중 3초마다 `getMarketMyView`. 방이 닫히면 "방이 닫혔어요"(기존 참가자 화면과 같은 처리), `game_started`로 참여 실패하면 "게임이 이미 시작됐어요".
- [ ] **Step 2: Verify** — `npx tsc --noEmit -p .` 오류 없음, `npx eslint app/game/hidden-market lib/game` 오류 없음.
- [ ] **Step 3: Commit** — `git commit -am "숨은 규칙 거래소: 참가자 화면"` (새 파일 add 포함)

### Task 6: 진행자 화면

**Files:**
- Create: `app/game/hidden-market/_components/market-host-room.tsx` (`MarketHostPage({ code })`)
- Create: `app/game/hidden-market/[code]/host/page.tsx`

**Interfaces:**
- Consumes: Task 4(`runSettlement`, API), Task 2(`generateMarket`), 기존 `CopyRow`, `ListedSwitch`, `CloseRoomButton`, `partyApi.claimHost/getHostLinks/kick/updateSettings`, `broadcastCooldownLeft`.

- [ ] **Step 1: Build the host screen** per spec §6 진행자. 진행자 링크(`?key=`) 처리와 링크·QR은 기억 포커 진행자 화면과 같은 방식. 게임 전: 라운드 수·시간 ToggleGroup(`stock_configure`), 참가자 목록·내보내기, "게임 시작"(참가자 수로 `generateMarket(n)` → `startMarket`). 진행 중: 라운드·남은 시간·"지금 넘기기", 실제 시세(host.prices)와 이번 라운드 live 매매 현황, 참가자별 현금·자산·시크릿, 규칙 원문(기본 접힘, "규칙 보기"), 단계와 다음 공개 라운드, 크게 보기. **정산 effect**: status playing이고 (board.closed 이거나 남은 시간 0)이면 라운드마다 한 번 `runSettlement(api, code, round, host.rules)`(ref는 실제 호출 직전에 남김), 실패하면 오류와 "다시 정산" 버튼. "지금 넘기기"도 같은 함수. 화면을 다시 열었을 때 이미 마감이 지났으면 곧바로 정산된다. 폴링: `getMarketHostView`를 진행 중 2초, 그 밖 3초. 끝: 최종 순위·규칙 원문. 방 관리(목록 공개 스위치·방 닫기)는 기존 컴포넌트.
- [ ] **Step 2: Verify** — tsc, eslint 오류 없음.
- [ ] **Step 3: Commit** — `git commit -am "숨은 규칙 거래소: 진행자 화면"`

### Task 7: 전광판 화면

**Files:**
- Create: `app/game/hidden-market/_components/market-display-room.tsx` (`MarketDisplayPage({ code })`)
- Create: `app/game/hidden-market/[code]/display/page.tsx`

**Interfaces:**
- Consumes: Task 4·5, `partyApi.registerDisplay`, `usePolling`, `stopWhenGone`.

- [ ] **Step 1: Build the display screen** per spec §6 전광판: 전광판 키 등록은 기억 포커 전광판과 같은 방식, `getMarketBoard`를 `usePolling`(진행 중 1초, 그 밖 3초, 버전 단축). 게임 전: 참여 QR·참가자 이름. 진행 중: 7종목 시세판(가격·변동·Sparkline), 라운드·남은 시간·"다음 공개 n라운드", 규칙 패널, 순위표(assets null이면 순위만), 지난 라운드 매매 현황. 끝: 최종 순위·규칙 원문. 루트는 다른 전광판처럼 `fixed inset-0 z-[60] … overflow-y-auto lg:overflow-hidden`, 좁은 화면에서는 세로로 쌓임.
- [ ] **Step 2: Verify** — tsc, eslint 오류 없음.
- [ ] **Step 3: Commit** — `git commit -am "숨은 규칙 거래소: 전광판 화면"`

### Task 8: 게임 페이지·메뉴 등록·문서

**Files:**
- Create: `app/game/hidden-market/page.tsx`
- Modify: `app/page.tsx`, `components/app-sidebar.tsx`, `components/search-dialog.tsx`, `CLAUDE.md`

**Interfaces:**
- Consumes: `OnlineCard({ game: "stock", basePath: MARKET_BASE_PATH })`.

- [ ] **Step 1: Build the game page**: 제목 "숨은 규칙 거래소", 한 줄 소개, 진행 방법 카드(종목 7개·시작 현금·라운드와 2초 간격·규칙 단계 공개·시크릿·최종 자산 순위), `OnlineCard`. 로컬 모드 없음.
- [ ] **Step 2: Register** — 대시보드·사이드바·도구 검색에 "Hidden Market" / "숨은 규칙 거래소 - 주가의 숨은 규칙을 추리해 가장 큰 자산 만들기 (온라인 방)" / `/game/hidden-market`(기존 게임 항목과 같은 모양). CLAUDE.md 게임 목록에 27번 항목(규칙 엔진·서버 구조·시크릿·2초 간격·마이그레이션 0019·localStorage 없음)과 party 공용 섹션의 game 목록에 `stock` 추가.
- [ ] **Step 3: Verify** — `npx tsc --noEmit -p .`, `npx eslint app/game lib/game tests/party`, `npx vitest run lib`, `npm run build` 모두 성공.
- [ ] **Step 4: Commit** — `git commit -am "숨은 규칙 거래소: 게임 페이지와 메뉴 등록"`
