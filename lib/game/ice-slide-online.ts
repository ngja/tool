// 얼음판 대소동 온라인 화면용 순수 함수: 이름, 경로 재생 프레임, 결과 문구, 다음 라운드 계획.
import { applyMove, planRound, SOLVE_MAX_DEPTH, type Board, type Dir, type Move, type Positions, type Target } from "./ice-slide"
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

/** 다음 라운드의 목표와 시작 배치. status 가 playing 이고 round 가 null 이거나 result 일 때만 부른다 */
export function nextRoundPlan(board: IceBoard, rng: () => number = Math.random): { target: number; positions: Positions } {
  return planRound(
    { walls: board.walls ?? [], targets: board.targets ?? [] },
    { positions: board.positions, mode: board.mode, used: board.used },
    rng,
  )
}
