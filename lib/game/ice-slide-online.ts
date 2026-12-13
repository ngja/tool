// 얼음판 대소동 온라인 화면용 순수 함수: 이름, 경로 재생 프레임, 결과 문구, 자동 재생 여부, 마감 키, 밀린 이동 프레임, 응답 순서, 다음 라운드 계획.
import { applyMove, planRound, SIZE, SOLVE_MAX_DEPTH, type Board, type Dir, type Move, type Positions, type Target } from "./ice-slide"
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

/** 시작 위치부터 이동을 하나씩 적용한 위치들(시작 포함, 길이 moves+1). 제자리 이동은 위치가 그대로 */
export function replayFrames(board: Board, start: Positions, moves: Move[]): Positions[] {
  const frames: Positions[] = [start]
  let cur = start
  for (const m of moves) {
    cur = applyMove(board, cur, m) ?? cur
    frames.push(cur)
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
export function stepFrames(current: Positions, next: Positions, moves: IceDemoMove[]): Positions[] | null {
  if (samePositions(current, next)) return null
  // 새 이동이 적은 쪽(뒤에서부터)을 먼저 본다
  for (let k = moves.length - 1; k >= 0; k--) {
    const frames: Positions[] = []
    let cur = current
    let ok = true
    for (let i = k; i < moves.length; i++) {
      const m = moves[i]
      if (cur[m.a] !== m.from) {
        ok = false
        break
      }
      cur = cur.map((c, a) => (a === m.a ? m.to : c))
      frames.push(cur)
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

/** 다음 라운드의 목표와 시작 배치. status 가 playing 이고 round 가 null 이거나 result 일 때만 부른다 */
export function nextRoundPlan(board: IceBoard, rng: () => number = Math.random): { target: number; positions: Positions } {
  return planRound(
    { walls: board.walls ?? [], targets: board.targets ?? [] },
    { positions: board.positions, mode: board.mode, used: board.used },
    rng,
  )
}
