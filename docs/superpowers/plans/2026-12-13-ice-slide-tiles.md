# 얼음판 대소동 특수 타일·최단 해 보너스 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 「얼음판 대소동」에 진행자가 라운드마다 개수를 정하는 눈더미·썰매 경사판·얼음굴 타일과 최단 해 보너스 스위치를 더한다.

**Architecture:** 타일은 라운드마다 진행자 브라우저가 만들어 `ice_open_round`로 보내고 서버가 라운드 행에 저장한다. 미끄러짐 규칙 하나(`slidePath`)를 TS 엔진·최단 해 탐색·SQL `_ice_slide`가 똑같이 구현하고, 무작위 대조 테스트로 일치를 보장한다. 화면은 같은 규칙으로 경로를 다시 계산해 꺾임·굴 이동을 그린다.

**Tech Stack:** Next.js 16, React 19, TypeScript, Tailwind v4 + shadcn/ui, Supabase(plpgsql RPC), Vitest.

**Spec:** `docs/superpowers/specs/2026-12-13-ice-slide-tiles-design.md` (기본 게임: `docs/superpowers/specs/2026-12-13-ice-slide-design.md`)

## Global Constraints

- 브랜치 `feat/ice-slide`에서 이어서 작업. 사용자에게 보이는 글은 한국어.
- 타일 개수: 진행자가 라운드마다 정함. 눈더미 0~4개, 경사판 0~3개(하나마다 색 0..3·방향 `"/"`·`"\\"` 무작위), 얼음굴 0~2쌍(`TILE_MAX = { snow: 4, slope: 3, tunnel: 2 }`). 굴은 같은 쌍끼리만 이어짐.
- 타일을 놓지 않는 칸: 목표 칸 17개, `CENTER` 4칸, `CENTER_RING` 12칸 `[102,103,104,105,118,121,134,137,150,151,152,153]`, 그 라운드의 동물 시작 칸, 다른 타일 칸, **다른 타일 칸의 상하좌우 이웃**.
- 경사판 꺾임: `"/"` 위(0)→오른쪽(1), 오른쪽(1)→위(0), 아래(2)→왼쪽(3), 왼쪽(3)→아래(2). `"\\"` 위(0)→왼쪽(3), 왼쪽(3)→위(0), 아래(2)→오른쪽(1), 오른쪽(1)→아래(2). 같은 색 동물에게는 평범한 칸.
- 한 번 이동의 진행 칸 수 안전장치 1024(넘으면 그 자리에서 멈춘 것으로 봄). TS·SQL 동일.
- 타일 JSON(서버·클라이언트 공통): `{"snow": number[], "slopes": {"cell": number, "color": number, "kind": "/" | "\\"}[], "tunnels": [number, number][]}`. 서버 뷰는 항상 이 정규형으로 돌려준다(타일 없는 라운드 = `{"snow":[],"slopes":[],"tunnels":[]}`).
- 보너스: 보너스 켜진 라운드에서 성공 이동 수 = 최단 해 길이(최단 해가 null이면 없음) → +1점. 점수 = 목표 수 + 보너스 수, 순위는 점수 기준.
- 타일이 꺼진 라운드의 동작과 기존 테스트 결과는 바뀌지 않는다.
- 기존 규칙 유지: security-definer RPC만, RLS 정책 없음, 잠금 순서 게임 → 라운드, 결과 전 최적해는 진행자 뷰에만. `tests/party/` 방은 `createPartyRoom`으로만.
- 새 코드는 `npm run lint` 오류를 늘리지 않는다. 커밋 메시지 끝에 `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. 같은 보드·타일·위치에서 TS `slide`, 최단 해 탐색의 내부 미끄러짐, SQL `_ice_slide`가 한 경우라도 다름 → Task 2·3의 무작위 대조 테스트(경사판·굴 바로 옆에 동물이 있는 배치 포함).
2. 경사판과 굴이 맞물린 고리 → `generateTiles`가 절대 만들지 않음(Task 1 시드 500개 테스트), 서버는 1024 안전장치로 반드시 끝남(Task 3 테스트: 고리 배치를 직접 보내도 `ice_move`가 끝나고 결과를 돌려줌 — 서버는 고리 검사를 하지 않으므로 `ice_open_round`가 받아 줄 수 있음).
3. 이어가기 모드에서 앞 라운드 끝에 동물이 굴·눈더미 칸에 서 있음 → 다음 라운드 타일은 시작 칸을 피하므로 겹치지 않음(Task 1 테스트), 타일이 없는 다음 라운드는 영향 없음.
4. 시연 중 되돌리기 후 다시 이동해도 굴·경사판 결과가 서버와 화면에서 같음 → Task 3 테스트(되돌리기 후 같은 이동 결과 동일).
5. 최단 해가 "12번 넘게"인 보너스 라운드의 성공 → 보너스 없음(Task 3 테스트).

---

## File Structure

| 파일 | 변경 |
|---|---|
| `lib/game/ice-slide.ts` | `Tiles`, `TileCounts`, `TILE_MAX`, `NO_TILES`, `NO_COUNTS`, `CENTER_RING`, `slidePath`, `slide`가 타일 반영, `generateTiles`, `planRound`에 `counts` |
| `lib/game/ice-slide-solver.ts` | 타일이 있으면 경로표 기반 미끄러짐 |
| `supabase/migrations/20261213000025_party_ice_tiles.sql` | 라운드 `tiles`·`bonus`, 새 `_ice_slide`/`_ice_apply`, `ice_open_round` 새 서명, `ice_move`·`_ice_none_positions` 갱신, 뷰·점수 |
| `lib/game/party/types.ts`, `lib/game/party/api.ts` | `IceRound.tiles/bonus/bonus_awarded`, `IceStanding.bonuses`, `openIceRound` 인자 |
| `lib/game/ice-slide-online.ts` | `engineBoard`, `rulesOf`, `nextRoundPlan(counts)`, `prepareRound`, `MotionFrame`, `expandMove`, `stepFrames`/`replayFrames`가 `MotionFrame[]`, `resultLine` 보너스 |
| `app/game/ice-slide/_components/*` | 타일 그림, 경로 애니메이션, 배지·범례, 점수·보너스, 진행자 개수·보너스 설정 |
| `app/game/ice-slide/page.tsx`, `CLAUDE.md` | 설명 갱신 |

---

### Task 1: 엔진 — 타일 미끄러짐, 타일 생성, 라운드 계획

**Files:**
- Modify: `lib/game/ice-slide.ts`
- Test: `lib/game/ice-slide.test.ts`

**Interfaces:**
- Produces:
  - `type Slope = { cell: number; color: number; kind: "/" | "\\" }`
  - `type Tiles = { snow: number[]; slopes: Slope[]; tunnels: [number, number][] }`, `NO_TILES: Tiles`
  - `type TileCounts = { snow: number; slope: number; tunnel: number }` (tunnel = 쌍 수), `NO_COUNTS: TileCounts`, `TILE_MAX: TileCounts = { snow: 4, slope: 3, tunnel: 2 }`
  - `CENTER_RING: readonly number[]` (Global Constraints 값)
  - `Board = { walls: number[]; targets: Target[]; tiles?: Tiles }` (선택 필드 추가)
  - `type Waypoint = { cell: number; teleport: boolean }`
  - `slidePath(board: Board, positions: Positions, animal: number, dir: Dir): { end: number; waypoints: Waypoint[]; looped: boolean }`
  - `slide(...)`는 `slidePath(...).end` (서명 그대로)
  - `generateTiles(board: Board, positions: Positions, counts: TileCounts, rng?: Rng): Tiles` (counts 는 0..TILE_MAX 로 잘라 씀)
  - `planRound(board, input: { positions: Positions | null; mode: PositionMode; used: number[]; counts?: TileCounts }, rng?): { target: number; positions: Positions; tiles: Tiles }`

- [ ] **Step 1: Write the failing tests**

`emptyBoard()`에 타일을 얹어 쓴다. 예시 값은 테스트에서 손으로 확인 가능한 배치로 만든다.

```ts
test("타일 없음: slide 결과가 기존과 같다 (시드 보드 20개 × 무작위 위치·이동 200회, 기존 구현을 테스트 파일에 복사한 legacySlide 와 비교)")
test("눈더미: 들어가면 멈춘다", () => { /* 여우 (0,0) 오른쪽, 눈더미 (5,0) → 5 */ })
test("눈더미 칸에서 출발하면 그냥 미끄러진다")
test("경사판 / : 오른쪽으로 가다 위로 꺾인다, waypoints 에 경사판 칸")
test("경사판 \\ : 네 방향 꺾임 표")           // Global Constraints 꺾임 표 8가지 모두
test("같은 색 동물은 경사판을 통과하고 그 칸에 멈출 수도 있다")
test("꺾인 다음 칸이 벽/동물이면 경사판 직전 칸에서 멈춘다")
test("얼음굴: 반대쪽 굴에서 같은 방향으로 계속, waypoints = [입구(teleport false), 출구(teleport true)]")
test("얼음굴 두 쌍: 같은 쌍끼리만 이어진다")
test("경사판 두 개를 차례로 지나며 두 번 꺾인다 (이웃하지 않게 손으로 배치)")
test("얼음굴: 출구 앞이 막히면 출구 칸에서 멈춘다")
test("얼음굴: 출구에 다른 동물이 있으면 입구 직전 칸에서 멈춘다")
test("얼음굴 칸에서 출발하면 굴을 타지 않는다")
test("고리 배치에서 looped = true 이고 멈춘다 (1024 안전장치)")
test("generateTiles 불변식 (시드 500개, 개수 조합: 0/0/0, 4/0/0, 0/3/0, 0/0/2, 1/1/1, 4/3/2 와 무작위 조합)", () => {
  // 개수: 눈더미·굴은 정확히 counts, 경사판·굴은 고리 회피로 줄어들 수 있지만 4/3/2 기준 시드 95% 이상은 정확히 counts
  // 금지 칸(목표·CENTER·CENTER_RING·시작 칸·서로·서로의 상하좌우 이웃) 없음
  // 모든 칸(CENTER 제외) × 방향 × 동물 색에 대해 혼자 미끄러질 때 looped 가 false
})
test("generateTiles: TILE_MAX 보다 큰 counts 는 TILE_MAX 로 잘린다")
test("planRound: counts 없으면 tiles = NO_TILES, 기존 테스트 그대로 통과")
test("planRound: 타일을 반영해 이미 서 있거나 한 번에 닿는 목표를 고르지 않는다, 타일은 시작 칸을 피한다")
```

- [ ] **Step 2: Run** `npx vitest run lib/game/ice-slide.test.ts` → 새 테스트 FAIL
- [ ] **Step 3: Implement**

`slidePath` 알고리즘(이 순서가 SQL·탐색과 같아야 함):

```ts
// occupied(c): 자기 말고 다른 동물이 c에 있음. color = animal(동물 인덱스 = 색)
let c = positions[animal], d = dir; const waypoints: Waypoint[] = []
for (let steps = 0; steps < 1024; steps++) {
  if (walls[c] & (1 << d)) return { end: c, waypoints, looped: false }
  const n = c + STEP[d]
  if (occupied(n)) return { end: c, waypoints, looped: false }
  if (tiles.snow.includes(n)) return { end: n, waypoints, looped: false }
  const slope = tiles.slopes.find((s) => s.cell === n)
  if (slope && slope.color !== animal) {
    const d2 = DEFLECT[slope.kind][d]
    if ((walls[n] & (1 << d2)) || occupied(n + STEP[d2])) return { end: c, waypoints, looped: false }
    waypoints.push({ cell: n, teleport: false }); c = n; d = d2; continue
  }
  const pair = tiles.tunnels.find((t) => t[0] === n || t[1] === n)
  if (pair) {
    const exit = pair[0] === n ? pair[1] : pair[0]
    if (occupied(exit)) return { end: c, waypoints, looped: false }
    waypoints.push({ cell: n, teleport: false }, { cell: exit, teleport: true }); c = exit; continue
  }
  c = n
}
return { end: c, waypoints, looped: true }
```

`generateTiles`: 허용 칸(이웃 금지 포함)에서 무작위로 고르고, 경사판·굴이 있으면 고리 검사(모든 칸 × 방향 × 색, 다른 동물 없음)를 통과할 때까지 다시 뽑는다(50번). 그래도 안 되면 경사판 → 굴 순으로 하나씩 줄여 다시 50번씩. 눈더미 수는 줄이지 않는다. `planRound`: 배치 → `generateTiles` → `{ ...board, tiles }`로 목표 고르기. 배치를 다시 뽑는 반복에서는 타일도 다시 만든다.

- [ ] **Step 4: Run** `npx vitest run lib/game/ice-slide.test.ts` → PASS
- [ ] **Step 5: Commit** `git add lib/game/ice-slide.ts lib/game/ice-slide.test.ts && git commit -m "얼음판 대소동: 특수 타일 미끄러짐·타일 생성"`

---

### Task 2: 최단 해 탐색에 타일 반영

**Files:**
- Modify: `lib/game/ice-slide-solver.ts`
- Test: `lib/game/ice-slide-solver.test.ts`

**Interfaces:**
- Consumes: Task 1 `Board.tiles`, `slidePath`, `slide`
- Produces: `solve(board, positions, target, limits?)` 서명 그대로. 타일이 없거나 `NO_TILES`면 지금의 `slideTable`/`fastSlide` 경로를 그대로 쓴다.

- [ ] **Step 1: Write the failing tests**

```ts
test("타일 보드에서 내부 미끄러짐이 slide 와 같다 (시드 30개 × generateTiles TILE_MAX × 무작위 위치 200 × 16이동, 경사판·굴 옆 칸에 동물을 일부러 둔 위치 포함)")
test("눈더미 덕분에 짧아지는 손 배치의 최소 횟수")
test("경사판으로 꺾어야만 닿는 손 배치의 최소 횟수")
test("굴을 지나야만 닿는 손 배치의 최소 횟수")
test("타일 보드 30개: 반환 경로는 applyMove 가 매 단계 null 이 아니고 끝 상태 isSolved")
test("타일 보드에서 정규화 없는 단순 BFS 와 길이가 같다 (깊이 5까지, 시드 40개)")
```

- [ ] **Step 2: Run** `npx vitest run lib/game/ice-slide-solver.test.ts` → FAIL
- [ ] **Step 3: Implement** — 칸·방향·색마다 "혼자 미끄러질 때의 경로"(지나는 칸 목록, 경사판 꺾임 직전 칸·굴 입구 표시 포함)를 미리 만들고, 이동 때 그 목록을 따라가며 Task 1 규칙대로 첫 막힘에서 멈춘다(경사판 칸 다음 칸 점유 → 경사판 직전 칸, 굴 출구 점유 → 입구 직전 칸). 결과는 `slide`와 정확히 같아야 한다. 타일 없는 보드는 지금 코드 그대로.
- [ ] **Step 4: Run** `npx vitest run lib/game/ice-slide-solver.test.ts` → PASS, 전체 30개 시드 테스트 30초 안
- [ ] **Step 5: Commit** `git add lib/game/ice-slide-solver.ts lib/game/ice-slide-solver.test.ts && git commit -m "얼음판 대소동: 최단 해 탐색에 특수 타일 반영"`

---

### Task 3: 서버 — 라운드 타일, 타일 미끄러짐, 보너스 점수

**Files:**
- Create: `supabase/migrations/20261213000025_party_ice_tiles.sql`
- Modify: `tests/party/ice.test.ts`

**Interfaces:**
- Consumes: 기존 `…0023`, `…0024` (`_ice_board`, `_ice_finish`, `_ice_none_positions`, `ice_move`, `ice_open_round`, 잠금 순서·권한 패턴), Task 1 TS 규칙
- Produces:
  - `ice_rounds.tiles jsonb not null default '{}'`, `ice_rounds.bonus boolean not null default false`
  - `_ice_tiles(p jsonb) returns jsonb`: 정규형으로 바꿈(`'{}'` → `{"snow":[],"slopes":[],"tunnels":[]}`)
  - `_ice_slide(p_walls int[], p_tiles jsonb, p_positions int[], p_animal int, p_dir int) returns int` — Task 1 `slidePath`와 같은 순서·규칙, 1024 안전장치, 기존 null/범위 가드 유지
  - `_ice_apply(p_walls int[], p_tiles jsonb, p_positions int[], p_moves jsonb) returns int[]`
  - 기존 4인자 `_ice_slide`, 3인자 `_ice_apply`, 5인자 `ice_open_round`는 호출부를 바꾼 뒤 `drop function`
  - `_ice_none_positions(p_walls int[], rd ice_rounds)` 서명 그대로, 내부에서 `rd.tiles` 사용
  - `ice_move`: `_ice_slide(g.walls, rd.tiles, ...)`
  - `ice_open_round(p_code text, p_number int, p_target int, p_positions int[], p_solution jsonb, p_tiles jsonb, p_bonus boolean) returns void`: 타일 검사(형식, 눈더미 ≤ 4개, 경사판 ≤ 3개(color 0..3, kind `/`·`\`), 굴 ≤ 2쌍(쌍마다 칸 2개), 모든 칸 0..255·서로 다름·서로 상하좌우 이웃 아님·목표 칸 아님·CENTER/CENTER_RING 아님·`p_positions` 아님) → 어기면 `invalid_puzzle`. 정규형으로 저장. 해 검증·"이미 풀린 목표" 검사는 타일 반영.
  - 뷰 `round`에 `tiles`(항상, 정규형), `bonus`, `bonus_awarded`(result 이고 success 일 때만 true/false, 그 밖엔 null). standings에 `bonuses`, `score = 목표 수 + 보너스 수`, 순위는 score.
  - 고리 검사는 서버에서 하지 않는다(1024 안전장치로 충분).
- 권한: 새 내부 함수 revoke, `ice_open_round` grant authenticated(기존 패턴).

- [ ] **Step 1: Write the failing tests** (`describe("특수 타일과 보너스")`, 라운드는 `planRound({counts})` + `solve`로 연다)

```ts
test("타일 없는 라운드: 뷰 tiles 가 정규형 빈 값, 기존 동작 그대로")    // 기존 23개 테스트도 함께 통과해야 함
test("ice_move 결과가 TS slide 와 같다: TILE_MAX 타일 라운드, 이동 30회 (경사판·굴 지나는 이동 포함되도록 배치 선택)")
test("되돌리기 후 같은 이동을 다시 해도 결과가 같다")                     // Review Focus 4
test("고리 타일을 직접 보내도 ice_move 가 끝나고 결과를 돌려준다")          // Review Focus 2: 경사판 여러 개 + 굴로 손으로 만든 고리(이웃 금지는 지키면서)
test("잘못된 타일은 invalid_puzzle: 눈더미 5개, 경사판 4개, 굴 3쌍, 타일끼리 이웃, 목표 칸 위, CENTER_RING 위, 시작 칸 위, 굴 한 칸만, kind 이상")
test("타일을 반영한 해만 받는다: 타일 없는 보드 기준 해를 타일 라운드에 보내면 invalid_puzzle (그런 배치를 골라서)")
test("보너스 라운드에서 최단 횟수로 성공하면 bonus_awarded true, score 2, bonuses 1")
test("보너스 라운드에서 더 길게 성공하면 bonus_awarded false, score 1")
test("보너스 꺼진 라운드에서 최단 횟수 성공은 보너스 없음")
test("최단 해가 null 인 보너스 라운드 성공은 보너스 없음")                 // Review Focus 5: solution null 로 연 라운드
test("모두 실패 시 다음 위치 = 타일 반영한 최적해 끝 위치")
```

- [ ] **Step 2: Run** `npx vitest run tests/party/ice.test.ts` → 새 테스트 FAIL
- [ ] **Step 3: Write the migration**
- [ ] **Step 4: Apply and run** `npm run db:push -- --yes` 후 `npx vitest run tests/party/ice.test.ts tests/party/lobby.test.ts` → 전부 PASS
- [ ] **Step 5: Commit** `git add supabase/migrations/20261213000025_party_ice_tiles.sql tests/party/ice.test.ts && git commit -m "얼음판 대소동: 서버 특수 타일·최단 해 보너스"`

---

### Task 4: 클라이언트 타입·API·화면 도우미

**Files:**
- Modify: `lib/game/party/types.ts`, `lib/game/party/api.ts`, `lib/game/ice-slide-online.ts`
- Test: `lib/game/ice-slide-online.test.ts`

**Interfaces:**
- Consumes: Task 1 타입·`planRound`·`slidePath`, Task 3 뷰 모양
- Produces:
  - `IceRound`에 `tiles: Tiles`, `bonus: boolean`, `bonus_awarded: boolean | null`; `IceStanding`에 `bonuses: number`
  - `openIceRound(code, number, target, positions, solution: Move[] | null, tiles: Tiles, bonus: boolean)` → `p_tiles`, `p_bonus`
  - `engineBoard(board: IceBoard): Board | null` — walls·targets + `board.round?.tiles`(없으면 `NO_TILES`)
  - `type RoundRules = { counts: TileCounts; bonus: boolean }`, `rulesOf(round: IceRound | null): RoundRules` (타일 개수(굴은 쌍 수)와 `bonus`로 복원, null이면 모두 0·false)
  - `nextRoundPlan(board: IceBoard, counts: TileCounts, rng?): { target: number; positions: Positions; tiles: Tiles }`
  - `prepareRound(board: IceBoard, counts: TileCounts, solveFn: (b: Board, p: Positions, t: Target) => Promise<SolveResult>, rng?): Promise<{ target: number; positions: Positions; tiles: Tiles; moves: Move[] | null }>` — 해가 null이고 타일이 하나라도 있으면 같은 목표·배치로 `generateTiles`만 다시(새 타일에서 목표가 이미 풀렸거나 한 번에 닿으면 그 시도는 버림) 최대 3번 더 시도
  - `type MotionFrame = { positions: Positions; teleport: boolean }`
  - `expandMove(board: Board, positions: Positions, move: Move): MotionFrame[]` — `slidePath`의 waypoints마다 그 동물만 옮긴 프레임(굴 출구 프레임은 `teleport: true`), 마지막은 끝 칸. 같은 칸이 연달아 나오면 하나로.
  - `replayFrames(board, start, moves): MotionFrame[]` (첫 프레임 = 시작, `teleport: false`)
  - `stepFrames(board: Board, current: Positions, next: Positions, moves: IceDemoMove[]): MotionFrame[] | null` — 기존 매칭 로직 + 각 이동을 `expandMove`로 펼침(`IceDemoMove.d` 사용)
  - `resultLine`: `bonus_awarded`이면 "최단 해! 보너스 +1"

- [ ] **Step 1: Write the failing tests**: `engineBoard`(타일 포함/라운드 없음), `rulesOf` 4가지(라운드 없음, 타일 없음, 눈더미 3·경사판 2·굴 2쌍, 보너스만), `nextRoundPlan`이 counts를 반영, `prepareRound`(가짜 solveFn: 처음 두 번 null → 세 번째 성공 시 타일만 바뀌고 목표·배치 그대로; 개수 모두 0이면 재시도 없음), `expandMove`(경사판 1 waypoint, 굴 2 waypoint + teleport, 타일 없음 1프레임), `replayFrames` 마지막 위치 = `applyMoves`, `stepFrames`가 꺾이는 이동을 펼침, `resultLine` 보너스 문구.
- [ ] **Step 2: Run** `npx vitest run lib/game/ice-slide-online.test.ts` → FAIL
- [ ] **Step 3: Implement** — `replayFrames`/`stepFrames`의 반환 타입이 바뀌므로 화면 호출부(`use-solution-replay.ts`, `ice-board.tsx`)는 Task 5에서 맞춘다. 이 Task에서는 `npx tsc --noEmit` 오류가 화면 파일에만 남는지 확인하고, 남는 오류는 최소한의 타입 맞춤(`.map(f => f.positions)`)으로 컴파일만 되게 둔다.
- [ ] **Step 4: Run** `npx vitest run lib/game/ice-slide-online.test.ts` → PASS, `npm run test:unit` → PASS, `npx tsc --noEmit` → 오류 없음
- [ ] **Step 5: Commit** `git add lib/game/party lib/game/ice-slide-online.ts lib/game/ice-slide-online.test.ts app/game/ice-slide && git commit -m "얼음판 대소동: 특수 타일 클라이언트 API·도우미"`

---

### Task 5: 화면 — 타일 그림, 경로 애니메이션, 배지·범례, 점수

**Files:**
- Modify: `app/game/ice-slide/_components/{animals,ice-board,ice-big-board,ice-participant-room,ice-display-room,use-solution-replay}.tsx|ts`

**Interfaces:**
- Consumes: Task 4 `engineBoard`, `MotionFrame`, `replayFrames`, `stepFrames`, `rulesOf`, `resultLine`; `IceRound.tiles/bonus/bonus_awarded`, `IceStanding.bonuses`; Task 1 `Tiles`, `Slope`
- Produces:
  - `IceBoardSvg`의 `board: Board`는 `tiles`를 포함해 받는다(모든 화면이 `engineBoard`로 만든 보드를 넘김). `replay?: MotionFrame[] | null`.
  - `RuleBadges({ round }: { round: IceRound | null })`, `TileLegend({ tiles }: { tiles: Tiles })` (`animals.tsx` 또는 새 파일 `tiles.tsx`)

동작:
- 타일 그림: 눈더미(흰 눈 덩이), 경사판(그 동물 색 테두리의 대각선 판, ／·＼ 모양 그대로), 얼음굴(어두운 구멍, 쌍마다 다른 무늬·표시로 어느 두 칸이 한 쌍인지 보이게). 휴대폰 21px 칸에서 구별. 동물보다 아래 층.
- 애니메이션: 프레임마다 직선 구간은 지금처럼 transform 전환(구간마다 ~200ms), `teleport` 프레임은 전환 없이 이동(입구에서 작아지며 사라지고 출구에서 나타나는 짧은 효과는 구현자 판단). 단계 재생(여러 이동 한꺼번에)과 최단 해 재생 모두 `MotionFrame[]`.
- 배지: 전광판·휴대폰 상단에 이번 라운드에 켜진 규칙(개수 포함: "눈더미 3", "썰매 경사판 2", "얼음굴 2쌍", "최단 해 보너스"). 범례: 있는 타일만 한 줄씩(규칙 §2.3 요약).
- 순위: 점수, 목표 아이콘, 보너스 개수(예: "+1 보너스 ×2"). 결과 문구는 `resultLine`.
- 기존 동작(타일 없는 라운드)은 화면상 그대로.

- [ ] **Step 1: frontend-design 스킬로 타일 디자인 결정 후 구현**
- [ ] **Step 2: 확인** `npx tsc --noEmit`, `npm run lint` 새 오류 없음, `npm run test:unit` PASS
- [ ] **Step 3: Commit** `git add app/game/ice-slide && git commit -m "얼음판 대소동: 특수 타일 그림·경로 애니메이션·배지·보너스 점수"`

---

### Task 6: 진행자 개수·보너스 설정, 문서

**Files:**
- Modify: `app/game/ice-slide/_components/ice-host-room.tsx`, `app/game/ice-slide/page.tsx`, `CLAUDE.md`

**Interfaces:**
- Consumes: Task 4 `prepareRound`, `rulesOf`, `RoundRules`, `openIceRound(…, tiles, bonus)`; Task 5 `RuleBadges`
- Produces: 없음(마지막 Task)

동작:
- 개수 선택 3개(눈더미 0~4, 썰매 경사판 0~3, 얼음굴 0~2쌍; 0..`TILE_MAX` 숫자 버튼 묶음이나 `-`/`+` 단추, shadcn 컴포넌트로)와 보너스 스위치(shadcn `Switch`, 없으면 `npx shadcn@latest add switch`). 로비와 진행 중 모두 보이고, 진행 중에는 "다음 라운드부터 적용" 안내.
- 첫 로드·새로고침 때 초기값 = `rulesOf(현재 라운드)`(라운드가 없으면 모두 0·꺼짐). 그 뒤로는 진행자가 바꾼 값 유지.
- 라운드 열기(시작·다음 라운드·1라운드 다시 열기): `prepareRound(board, rules.counts, solveInWorker)` → `openIceRound(code, n, target, positions, moves, tiles, rules.bonus)`.
- 진행자 화면 상단과 크게 보기에 `RuleBadges`.
- 게임 페이지: 특수 타일·보너스 설명(규칙 §2.3, §2.5 요약), 진행자가 라운드마다 켠다는 안내.
- CLAUDE.md 항목 28: 타일 규칙, 진행자가 정하는 개수(최대 4/3/2쌍)·금지 칸·이웃 금지, 고리 방지, 라운드 저장(`…0025`), 보너스·점수, 새 서명.

- [ ] **Step 1: 구현**
- [ ] **Step 2: 확인** `npm run test:unit`, `npx vitest run tests/party/ice.test.ts tests/party/lobby.test.ts`, `npm run lint`(새 오류 없음), `npm run build` → 모두 성공
- [ ] **Step 3: Commit** `git add app/game/ice-slide CLAUDE.md components/ui && git commit -m "얼음판 대소동: 진행자 특수 타일 개수·보너스 설정, 문서"`
