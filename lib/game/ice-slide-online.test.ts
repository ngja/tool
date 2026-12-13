import { describe, expect, it } from "vitest"
import { applyMoves, generateBoard, type Move } from "./ice-slide"
import {
  ANIMAL_NAMES,
  COLOR_NAMES,
  ICE_BASE_PATH,
  SHAPE_NAMES,
  nextRoundPlan,
  replayFrames,
  resultLine,
  solutionMoves,
  targetLabel,
  toMoves,
} from "./ice-slide-online"
import type { IceBoard, IceRound } from "./party/types"

function seeded(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return s / 4294967296
  }
}

describe("상수", () => {
  it("이름 목록과 경로", () => {
    expect(ICE_BASE_PATH).toBe("/game/ice-slide")
    expect(ANIMAL_NAMES).toEqual(["여우", "개구리", "펭귄", "병아리"])
    expect(COLOR_NAMES).toEqual(["빨강", "초록", "파랑", "노랑"])
    expect(SHAPE_NAMES).toEqual(["별", "동그라미", "세모", "마름모"])
  })
})

describe("targetLabel", () => {
  it("색·모양·동물 이름", () => {
    expect(targetLabel({ cell: 0, color: 2, shape: 0 })).toBe("파랑 별 · 펭귄")
    expect(targetLabel({ cell: 0, color: 0, shape: 1 })).toBe("빨강 동그라미 · 여우")
    expect(targetLabel({ cell: 0, color: 1, shape: 2 })).toBe("초록 세모 · 개구리")
    expect(targetLabel({ cell: 0, color: 3, shape: 3 })).toBe("노랑 마름모 · 병아리")
  })
  it("무지개", () => {
    expect(targetLabel({ cell: 0, color: null, shape: null })).toBe("무지개 · 아무 동물")
  })
})

describe("replayFrames", () => {
  const board = generateBoard(seeded(7))
  const start = [0, 15, 240, 255]
  const moves: Move[] = [
    { animal: 0, dir: 2 },
    { animal: 1, dir: 3 },
    { animal: 2, dir: 1 },
    { animal: 0, dir: 1 },
  ]
  it("시작 포함 길이 moves+1, 마지막은 applyMoves", () => {
    const frames = replayFrames(board, start, moves)
    expect(frames).toHaveLength(moves.length + 1)
    expect(frames[0]).toEqual(start)
    expect(frames[frames.length - 1]).toEqual(applyMoves(board, start, moves))
  })
  it("이동이 없으면 시작만", () => {
    expect(replayFrames(board, start, [])).toEqual([start])
  })
})

describe("toMoves / solutionMoves", () => {
  it("시연 이동 {a,d,from,to} 를 Move 로", () => {
    expect(
      toMoves([
        { a: 2, d: 1, from: 10, to: 15 },
        { a: 0, d: 3, from: 40, to: 32 },
      ]),
    ).toEqual([
      { animal: 2, dir: 1 },
      { animal: 0, dir: 3 },
    ])
    expect(toMoves([])).toEqual([])
  })
  it("최단 해 [동물, 방향] 을 Move 로, null 이면 빈 배열", () => {
    expect(
      solutionMoves([
        [1, 0],
        [3, 2],
      ]),
    ).toEqual([
      { animal: 1, dir: 0 },
      { animal: 3, dir: 2 },
    ])
    expect(solutionMoves(null)).toEqual([])
  })
  it("시연 이동을 재생하면 기록된 도착 칸과 같다", () => {
    const board = generateBoard(seeded(11))
    const start = [0, 15, 240, 255]
    const moves: Move[] = [
      { animal: 0, dir: 2 },
      { animal: 3, dir: 0 },
    ]
    const frames = replayFrames(board, start, moves)
    const demoMoves = moves.map((m, i) => ({ a: m.animal, d: m.dir, from: frames[i][m.animal], to: frames[i + 1][m.animal] }))
    expect(replayFrames(board, start, toMoves(demoMoves))).toEqual(frames)
  })
})

function round(partial: Partial<IceRound>): IceRound {
  return {
    number: 1,
    target: 0,
    start_positions: [0, 1, 2, 3],
    phase: "result",
    remaining_ms: null,
    ready_ms: null,
    bids: [],
    demo: null,
    outcome: null,
    winner_id: null,
    final_positions: null,
    solution: null,
    solution_len: null,
    solution_exceeded: false,
    ...partial,
  }
}
const demo = (n: number) => ({
  participant_id: "p",
  name: "철수",
  bid: n,
  moves: Array.from({ length: n }, () => ({ a: 0, d: 0, from: 0, to: 0 })),
  undos: 0,
})

describe("resultLine", () => {
  it("성공, 최단보다 길게 풂", () => {
    expect(resultLine(round({ outcome: "success", demo: demo(5), solution_len: 3 }))).toBe("사실 3번이면 됐어요")
  })
  it("성공, 최단과 같음", () => {
    expect(resultLine(round({ outcome: "success", demo: demo(4), solution_len: 4 }))).toBe("최단 해!")
  })
  it("아무도 못 얻음, 해 있음", () => {
    expect(resultLine(round({ outcome: "none", solution_len: 4 }))).toBe("최단 4번 해답")
  })
  it("아무도 못 얻음, 상한 초과", () => {
    expect(resultLine(round({ outcome: "none", solution_exceeded: true }))).toBe("12번 안에는 해답이 없어요")
  })
  it("결과 전이면 빈 문자열", () => {
    expect(resultLine(round({ phase: "bidding" }))).toBe("")
  })
})

describe("nextRoundPlan", () => {
  const base = generateBoard(seeded(3))
  const iceBoard = (over: Partial<IceBoard>): IceBoard => ({
    status: "playing",
    target_count: 17,
    mode: "carry",
    walls: base.walls,
    targets: base.targets,
    positions: [0, 15, 240, 255],
    used: [],
    round: null,
    standings: [],
    participant_count: 1,
    ...over,
  })
  it("쓴 목표를 피한다", () => {
    const used = Array.from({ length: 16 }, (_, i) => i)
    for (let s = 1; s <= 10; s++) {
      expect(nextRoundPlan(iceBoard({ used }), seeded(s)).target).toBe(16)
    }
  })
  it("이어가기는 board.positions 를 그대로 쓴다", () => {
    const plan = nextRoundPlan(iceBoard({ used: [0] }), seeded(5))
    expect(plan.positions).toEqual([0, 15, 240, 255])
  })
  it("무작위 모드는 새 배치", () => {
    const plan = nextRoundPlan(iceBoard({ mode: "random" }), seeded(5))
    expect(new Set(plan.positions).size).toBe(4)
  })
})
