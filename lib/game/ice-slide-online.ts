// 얼음판 대소동 온라인 화면용 순수 함수: 이름, 경로 재생 프레임, 결과 문구, 자동 재생 여부, 마감 키, 밀린 이동 프레임, 응답 순서, 다음 라운드 계획.
import {
  generateTiles,
  isSolved,
  NO_COUNTS,
  NO_TILES,
  planRound,
  reachesWithin1,
  SIZE,
  slidePath,
  SOLVE_MAX_DEPTH,
  type Board,
  type Dir,
  type Move,
  type Positions,
  type Target,
  type TileCounts,
  type Tiles,
} from "./ice-slide"
import type { SolveResult } from "./ice-slide-solver"
import type { IceBoard, IceDemoMove, IceRound } from "./party/types"

export const ICE_BASE_PATH = "/game/ice-slide"

export const ANIMAL_NAMES = ["여우", "개구리", "펭귄", "병아리"] as const
export const COLOR_NAMES = ["빨강", "초록", "파랑", "노랑"] as const
export const SHAPE_NAMES = ["별", "동그라미", "세모", "마름모"] as const

/** 예: "파랑 별 · 펭귄", 무지개는 "무지개 · 아무 동물" */
export function targetLabel(t: Target): string {
  if (t.color === null || t.shape === null) return "무지개 · 아무 동물"
  return `${COLOR_NAMES[t.color]} ${SHAPE_NAMES[t.shape]} · ${ANIMAL_NAMES[t.color]}`
}

/** 화면에 그릴 한 프레임: 위치와, 굴 출구로 순간이동한 프레임인지 */
export type MotionFrame = { positions: Positions; teleport: boolean }

/** 보드 + 지금 라운드의 타일(없으면 타일 없음). 시작 전이면 null */
export function engineBoard(board: IceBoard): Board | null {
  if (!board.walls || !board.targets) return null
  return { walls: board.walls, targets: board.targets, tiles: board.round?.tiles ?? NO_TILES }
}

export type RoundRules = { counts: TileCounts; bonus: boolean }

/** 라운드에서 타일 개수(굴은 쌍 수)와 보너스 여부를 되살린다 */
export function rulesOf(round: IceRound | null): RoundRules {
  if (!round) return { counts: NO_COUNTS, bonus: false }
  const t = round.tiles
  return { counts: { snow: t.snow.length, slope: t.slopes.length, tunnel: t.tunnels.length }, bonus: round.bonus }
}

/** 이동 하나가 지나는 프레임들(시작 제외). 경사판·굴 입구 칸을 거치고 굴 출구 프레임은 teleport. 제자리면 빈 배열 */
export function expandMove(board: Board, positions: Positions, move: Move): MotionFrame[] {
  const { end, waypoints } = slidePath(board, positions, move.animal, move.dir)
  const cells = [...waypoints, { cell: end, teleport: false }]
  const frames: MotionFrame[] = []
  let last = positions[move.animal]
  for (const w of cells) {
    if (w.cell === last) continue
    last = w.cell
    frames.push({ positions: positions.map((c, a) => (a === move.animal ? w.cell : c)), teleport: w.teleport })
  }
  return frames
}

/** 두 프레임 사이에 움직인 동물(정확히 한 마리일 때만, 아니면 null) */
function movedAnimal(prev: Positions, next: Positions): number | null {
  let moved: number | null = null
  for (let a = 0; a < next.length; a++) {
    if (prev[a] === next[a]) continue
    if (moved !== null) return null
    moved = a
  }
  return moved
}

/** 같은 행·열의 두 칸 사이 방향(같은 줄이 아니거나 같은 칸이면 null) */
function dirBetween(from: number, to: number): Dir | null {
  const dx = (to % SIZE) - (from % SIZE)
  const dy = Math.floor(to / SIZE) - Math.floor(from / SIZE)
  if (dx !== 0 && dy !== 0) return null
  if (dx > 0) return 1
  if (dx < 0) return 3
  if (dy > 0) return 2
  if (dy < 0) return 0
  return null
}

/**
 * frames[i] 가 frames[i - 1] 과 같은 이동의 이어지는 구간인지(경사판에서 꺾여 계속, 굴 출구로 순간이동, 굴에서 나와 계속).
 * 화면이 이동 사이에만 쉬고 한 이동 안에서는 끊김 없이 미끄러지게 쓴다. frames[0] 은 출발 위치
 */
export function continuesMove(board: Board, frames: MotionFrame[], i: number): boolean {
  if (i < 2 || i >= frames.length) return false
  const cur = frames[i]
  if (cur.teleport) return true
  const prev = frames[i - 1]
  const a = movedAnimal(prev.positions, cur.positions)
  if (a === null || movedAnimal(frames[i - 2].positions, prev.positions) !== a) return false
  const at = prev.positions[a]
  // 다른 색 경사판 칸에는 멈추지 않으므로 거기서 이어진다
  if ((board.tiles ?? NO_TILES).slopes.some((s) => s.cell === at && s.color !== a)) return true
  // 굴 출구에서 들어간 방향 그대로 계속(출구에서 멈췄다면 그 방향은 막혀 있어 새 이동일 수 없다)
  if (prev.teleport && i >= 3) {
    const into = dirBetween(frames[i - 3].positions[a], frames[i - 2].positions[a])
    return into !== null && into === dirBetween(at, cur.positions[a])
  }
  return false
}

/** 순위의 보너스 표시. 예: "+1 보너스", "+1 보너스 ×2". 없으면 빈 문자열 */
export function bonusLabel(bonuses: number): string {
  if (bonuses <= 0) return ""
  return bonuses === 1 ? "+1 보너스" : `+1 보너스 ×${bonuses}`
}

/** 시작 위치부터 이동을 하나씩 적용한 프레임들(첫 프레임 = 시작). 제자리 이동은 프레임이 없다 */
export function replayFrames(board: Board, start: Positions, moves: Move[]): MotionFrame[] {
  const frames: MotionFrame[] = [{ positions: start, teleport: false }]
  let cur = start
  for (const m of moves) {
    const step = expandMove(board, cur, m)
    frames.push(...step)
    if (step.length > 0) cur = step[step.length - 1].positions
  }
  return frames
}

/** 서버 시연 이동 {a, d, from, to} → replayFrames 용 Move */
export function toMoves(moves: IceDemoMove[]): Move[] {
  return moves.map((m) => ({ animal: m.a, dir: m.d as Dir }))
}

/** 라운드 최단 해 [[동물, 방향], ...] → Move. 없으면 빈 배열 */
export function solutionMoves(solution: [number, number][] | null): Move[] {
  return (solution ?? []).map(([animal, dir]) => ({ animal, dir: dir as Dir }))
}

/** 결과 화면 한 줄. 결과(phase = result) 전에는 빈 문자열 */
export function resultLine(round: IceRound): string {
  if (round.phase !== "result") return ""
  const best = round.solution_len
  if (round.outcome === "success") {
    if (round.bonus_awarded) return "최단 해! 보너스 +1"
    const used = round.demo?.moves.length ?? null
    if (best === null || used === null) return ""
    return used > best ? `사실 ${best}번이면 됐어요` : "최단 해!"
  }
  if (round.outcome === "none") {
    return best !== null ? `최단 ${best}번 해답` : `${SOLVE_MAX_DEPTH}번 안에는 해답이 없어요`
  }
  return ""
}

/**
 * 결과 화면에서 최단 해를 저절로 재생할지. 알려 줄 게 있을 때만:
 * 아무도 못 얻었고 해답이 있거나, 성공했는데 더 짧은 해가 있었을 때(최단 해로 성공하면 "최단 해!"만)
 */
export function shouldAutoReplay(round: IceRound): boolean {
  if (round.phase !== "result" || !round.solution || round.solution.length === 0) return false
  if (round.outcome === "none") return true
  return round.outcome === "success" && !!round.demo && round.demo.moves.length > round.solution.length
}

/** 마감 tick 을 보낼 마감의 키(입찰 마감, 시연자마다 새 시연 마감). 마감이 없는 단계면 null */
export function tickDeadlineKey(round: IceRound | null): string | null {
  if (!round || (round.phase !== "bidding" && round.phase !== "demo")) return null
  return `${round.number}:${round.phase}:${round.demo?.participant_id ?? ""}`
}

/**
 * 지금 보이는 위치(current)에서 새 위치(next)까지를 시연 이동 기록의 뒷부분으로 설명할 수 있으면
 * 이동 하나씩 거친 프레임들(current 제외, next 포함). 설명되지 않거나 같은 위치면 null.
 * 폴링 한 번에 이동이 여럿 들어와도 동물이 벽을 뚫고 대각선으로 미끄러지지 않게 한다
 */
export function stepFrames(board: Board, current: Positions, next: Positions, moves: IceDemoMove[]): MotionFrame[] | null {
  if (samePositions(current, next)) return null
  // 새 이동이 적은 쪽(뒤에서부터)을 먼저 본다
  for (let k = moves.length - 1; k >= 0; k--) {
    const frames: MotionFrame[] = []
    let cur = current
    let ok = true
    for (let i = k; i < moves.length; i++) {
      const m = moves[i]
      if (cur[m.a] !== m.from) {
        ok = false
        break
      }
      let step = expandMove(board, cur, { animal: m.a, dir: m.d as Dir })
      // 보드로 다시 계산한 도착 칸이 서버 기록과 다르면 기록을 따라 한 번에 옮긴다
      if (step.length === 0 || step[step.length - 1].positions[m.a] !== m.to) {
        step = [{ positions: cur.map((c, a) => (a === m.a ? m.to : c)), teleport: false }]
      }
      frames.push(...step)
      cur = step[step.length - 1].positions
    }
    if (ok && samePositions(cur, next)) return frames
  }
  return null
}

/** 동물 한 마리만 같은 행이나 같은 열로 움직였는지(한 번의 미끄러짐으로 그려도 되는지) */
export function isSingleSlide(prev: Positions, next: Positions): boolean {
  const changed = next.flatMap((c, a) => (c !== prev[a] ? [a] : []))
  if (changed.length !== 1) return false
  const from = prev[changed[0]]
  const to = next[changed[0]]
  return Math.floor(from / SIZE) === Math.floor(to / SIZE) || from % SIZE === to % SIZE
}

export function samePositions(a: Positions, b: Positions): boolean {
  return a.length === b.length && a.every((c, i) => c === b[i])
}

/**
 * 응답 순서 지키기: begin() 으로 요청 번호를 받고, 응답이 오면 accept(번호) 가 true 일 때만 반영한다.
 * 이미 반영한 응답보다 먼저 시작했거나, 마지막 mark()(응답을 기다리지 않고 화면에 바로 반영) 전에 시작한 응답은 버린다
 */
export function createResponseGate() {
  let issued = 0
  let applied = 0
  let marked = 0
  return {
    begin: () => ++issued,
    accept: (seq: number) => {
      if (seq <= applied || seq <= marked) return false
      applied = seq
      return true
    },
    mark: () => {
      marked = issued
    },
  }
}

/** 다음 라운드의 목표·시작 배치·특수 타일. status 가 playing 이고 round 가 null 이거나 result 일 때만 부른다 */
export function nextRoundPlan(
  board: IceBoard,
  counts: TileCounts,
  rng: () => number = Math.random,
): { target: number; positions: Positions; tiles: Tiles } {
  return planRound(
    { walls: board.walls ?? [], targets: board.targets ?? [] },
    { positions: board.positions, mode: board.mode, used: board.used, counts },
    rng,
  )
}

const TILE_RETRIES = 3

/**
 * 라운드 계획 + 최단 해. 해가 없는데 타일이 있으면 같은 목표·배치로 타일만 다시 만들어(최대 3번 더) 해를 찾는다.
 * 새 타일에서 목표가 이미 풀렸거나 한 번에 닿으면 그 시도는 버린다. 끝내 못 찾으면 처음 계획과 moves null
 */
export async function prepareRound(
  board: IceBoard,
  counts: TileCounts,
  solveFn: (b: Board, p: Positions, t: Target) => Promise<SolveResult>,
  rng: () => number = Math.random,
): Promise<{ target: number; positions: Positions; tiles: Tiles; moves: Move[] | null }> {
  const plan = nextRoundPlan(board, counts, rng)
  const bare: Board = { walls: board.walls ?? [], targets: board.targets ?? [] }
  const target = bare.targets[plan.target]
  const first = await solveFn({ ...bare, tiles: plan.tiles }, plan.positions, target)
  if (first.moves !== null) return { ...plan, moves: first.moves }
  if (counts.snow + counts.slope + counts.tunnel === 0) return { ...plan, moves: null }
  for (let i = 0; i < TILE_RETRIES; i++) {
    const tiles = generateTiles(bare, plan.positions, counts, rng)
    const tiled: Board = { ...bare, tiles }
    if (isSolved(target, plan.positions) || reachesWithin1(tiled, plan.positions, target)) continue
    const r = await solveFn(tiled, plan.positions, target)
    if (r.moves !== null) return { target: plan.target, positions: plan.positions, tiles, moves: r.moves }
  }
  return { ...plan, moves: null }
}
