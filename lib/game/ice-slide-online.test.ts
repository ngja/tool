import { describe, expect, it } from "vitest"
import { applyMoves, generateBoard, NO_COUNTS, NO_TILES, reachesWithin1, isSolved, type Board, type Move, type Tiles } from "./ice-slide"
import {
  ANIMAL_NAMES,
  bonusLabel,
  COLOR_NAMES,
  continuesMove,
  ICE_BASE_PATH,
  SHAPE_NAMES,
  createResponseGate,
  engineBoard,
  expandMove,
  prepareRound,
  rulesOf,
  isSingleSlide,
  nextRoundPlan,
  replayFrames,
  resultLine,
  shouldAutoReplay,
  solutionMoves,
  stepFrames,
  targetLabel,
  tickDeadlineKey,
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
    { animal: 3, dir: 3 },
    { animal: 2, dir: 1 },
    { animal: 0, dir: 1 },
  ]
  it("시작 포함 길이 moves+1, 마지막은 applyMoves", () => {
    const frames = replayFrames(board, start, moves)
    expect(frames).toHaveLength(moves.length + 1)
    expect(frames[0]).toEqual({ positions: start, teleport: false })
    expect(frames[frames.length - 1].positions).toEqual(applyMoves(board, start, moves))
  })
  it("이동이 없으면 시작만", () => {
    expect(replayFrames(board, start, [])).toEqual([{ positions: start, teleport: false }])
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
    const demoMoves = moves.map((m, i) => ({ a: m.animal, d: m.dir, from: frames[i].positions[m.animal], to: frames[i + 1].positions[m.animal] }))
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
    tiles: NO_TILES,
    bonus: false,
    bonus_awarded: null,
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
      expect(nextRoundPlan(iceBoard({ used }), NO_COUNTS, seeded(s)).target).toBe(16)
    }
  })
  it("이어가기는 board.positions 를 그대로 쓴다", () => {
    const plan = nextRoundPlan(iceBoard({ used: [0] }), NO_COUNTS, seeded(5))
    expect(plan.positions).toEqual([0, 15, 240, 255])
  })
  it("counts 를 반영해 타일을 만든다", () => {
    const plan = nextRoundPlan(iceBoard({}), { snow: 3, slope: 2, tunnel: 1 }, seeded(5))
    expect(plan.tiles.snow).toHaveLength(3)
    expect(plan.tiles.slopes).toHaveLength(2)
    expect(plan.tiles.tunnels).toHaveLength(1)
    expect(nextRoundPlan(iceBoard({}), NO_COUNTS, seeded(5)).tiles).toEqual(NO_TILES)
  })
  it("무작위 모드는 새 배치", () => {
    const plan = nextRoundPlan(iceBoard({ mode: "random" }), NO_COUNTS, seeded(5))
    expect(new Set(plan.positions).size).toBe(4)
  })
})

describe("tickDeadlineKey", () => {
  it("입찰 마감은 라운드·단계로", () => {
    expect(tickDeadlineKey(round({ number: 3, phase: "bidding" }))).toBe("3:bidding:")
  })
  it("시연 마감은 시연자마다 새 마감", () => {
    expect(tickDeadlineKey(round({ number: 2, phase: "demo", demo: demo(3) }))).toBe("2:demo:p")
    expect(tickDeadlineKey(round({ number: 2, phase: "demo", demo: { ...demo(3), participant_id: "q" } }))).toBe("2:demo:q")
  })
  it("생각·결과·라운드 없음은 마감이 없다", () => {
    expect(tickDeadlineKey(round({ phase: "thinking" }))).toBeNull()
    expect(tickDeadlineKey(round({ phase: "result" }))).toBeNull()
    expect(tickDeadlineKey(null)).toBeNull()
  })
})

describe("shouldAutoReplay", () => {
  const sol = (n: number): [number, number][] => Array.from({ length: n }, () => [0, 0] as [number, number])
  it("아무도 못 얻었고 해답이 있으면 재생", () => {
    expect(shouldAutoReplay(round({ outcome: "none", solution: sol(4), solution_len: 4 }))).toBe(true)
  })
  it("아무도 못 얻었는데 해답이 없으면(상한 초과) 재생하지 않는다", () => {
    expect(shouldAutoReplay(round({ outcome: "none", solution_exceeded: true }))).toBe(false)
  })
  it("성공했는데 더 짧은 해가 있었으면 재생", () => {
    expect(shouldAutoReplay(round({ outcome: "success", demo: demo(5), solution: sol(3), solution_len: 3 }))).toBe(true)
  })
  it("최단 해로 성공하면 재생하지 않는다", () => {
    expect(shouldAutoReplay(round({ outcome: "success", demo: demo(3), solution: sol(3), solution_len: 3 }))).toBe(false)
  })
  it("결과 전에는 재생하지 않는다", () => {
    expect(shouldAutoReplay(round({ phase: "demo", outcome: null, solution: sol(3), solution_len: 3 }))).toBe(false)
  })
})

describe("stepFrames", () => {
  const open: Board = { walls: new Array(256).fill(0), targets: [] }
  // 0 → 5 (오른쪽), 5 → 85 (아래), 동물 1: 15 → 255 (아래)
  const moves = [
    { a: 0, d: 1, from: 0, to: 5 },
    { a: 0, d: 2, from: 5, to: 85 },
    { a: 1, d: 2, from: 15, to: 255 },
  ]
  it("밀린 이동을 한 번씩 거치는 프레임(지금 위치 제외, 끝 포함)", () => {
    expect(stepFrames(open, [0, 15, 240, 250], [85, 255, 240, 250], moves)?.map((f) => f.positions)).toEqual([
      [5, 15, 240, 250],
      [85, 15, 240, 250],
      [85, 255, 240, 250],
    ])
  })
  it("이미 반영된 이동은 건너뛴다", () => {
    expect(stepFrames(open, [5, 15, 240, 250], [85, 255, 240, 250], moves)?.map((f) => f.positions)).toEqual([
      [85, 15, 240, 250],
      [85, 255, 240, 250],
    ])
  })
  it("이동 하나면 프레임 하나", () => {
    expect(stepFrames(open, [85, 15, 240, 250], [85, 255, 240, 250], moves)?.map((f) => f.positions)).toEqual([[85, 255, 240, 250]])
  })
  it("이동 기록으로 설명되지 않으면(되돌리기, 실패로 원위치 등) null", () => {
    expect(stepFrames(open, [85, 255, 240, 250], [0, 15, 240, 250], moves)).toBeNull()
    expect(stepFrames(open, [0, 15, 240, 250], [85, 255, 240, 250], [])).toBeNull()
    expect(stepFrames(open, [0, 15, 240, 251], [85, 255, 240, 250], moves)).toBeNull()
  })
  it("꺾이는 이동은 지나간 칸마다 프레임으로 펼친다", () => {
    const board: Board = { walls: new Array(256).fill(0), targets: [], tiles: { snow: [], slopes: [{ cell: 85, color: 1, kind: "/" }], tunnels: [] } }
    // 동물 0: 80 에서 오른쪽, 85 경사판에서 위로 꺾여 5 에서 멈춤
    const frames = stepFrames(board, [80, 255, 254, 253], [5, 255, 254, 253], [{ a: 0, d: 1, from: 80, to: 5 }])
    expect(frames?.map((f) => f.positions[0])).toEqual([85, 5])
  })
  it("같은 위치면 null", () => {
    expect(stepFrames(open, [85, 255, 240, 250], [85, 255, 240, 250], moves)).toBeNull()
  })
})

describe("isSingleSlide", () => {
  it("한 마리가 같은 줄이나 같은 칸 열로 움직임", () => {
    expect(isSingleSlide([0, 15, 240, 250], [5, 15, 240, 250])).toBe(true)
    expect(isSingleSlide([5, 15, 240, 250], [85, 15, 240, 250])).toBe(true)
  })
  it("한 마리가 대각선으로(두 번 이상 이동) 바뀌면 아니다", () => {
    expect(isSingleSlide([0, 15, 240, 250], [85, 15, 240, 250])).toBe(false)
  })
  it("두 마리 이상 바뀌거나 그대로면 아니다", () => {
    expect(isSingleSlide([0, 15, 240, 250], [5, 31, 240, 250])).toBe(false)
    expect(isSingleSlide([0, 15, 240, 250], [0, 15, 240, 250])).toBe(false)
  })
})

describe("createResponseGate", () => {
  it("늦게 시작한 응답이 먼저 오면 먼저 시작한 응답은 버린다", () => {
    const gate = createResponseGate()
    const a = gate.begin()
    const b = gate.begin()
    expect(gate.accept(b)).toBe(true)
    expect(gate.accept(a)).toBe(false)
  })
  it("순서대로 오면 모두 받는다", () => {
    const gate = createResponseGate()
    const a = gate.begin()
    expect(gate.accept(a)).toBe(true)
    const b = gate.begin()
    expect(gate.accept(b)).toBe(true)
  })
  it("화면에 바로 반영(mark)하기 전에 시작한 응답은 버리고, 그 뒤에 시작한 응답은 받는다", () => {
    const gate = createResponseGate()
    const before = gate.begin()
    gate.mark()
    const after = gate.begin()
    expect(gate.accept(before)).toBe(false)
    expect(gate.accept(after)).toBe(true)
  })
})

const emptyBoard: Board = { walls: new Array(256).fill(0), targets: [] }

describe("engineBoard", () => {
  const base = generateBoard(seeded(3))
  const iceBoard = (round: IceRound | null): IceBoard => ({
    status: "playing",
    target_count: 17,
    mode: "carry",
    walls: base.walls,
    targets: base.targets,
    positions: [0, 15, 240, 255],
    used: [],
    round,
    standings: [],
    participant_count: 1,
  })
  it("라운드의 타일을 담는다", () => {
    const tiles: Tiles = { snow: [40], slopes: [], tunnels: [[50, 60]] }
    expect(engineBoard(iceBoard(round({ tiles })))).toEqual({ walls: base.walls, targets: base.targets, tiles })
  })
  it("라운드가 없으면 타일 없음", () => {
    expect(engineBoard(iceBoard(null))).toEqual({ walls: base.walls, targets: base.targets, tiles: NO_TILES })
  })
  it("보드가 시작 전이면 null", () => {
    expect(engineBoard({ ...iceBoard(null), walls: null, targets: null })).toBeNull()
  })
})

describe("rulesOf", () => {
  it("라운드 없음", () => {
    expect(rulesOf(null)).toEqual({ counts: NO_COUNTS, bonus: false })
  })
  it("타일 없음", () => {
    expect(rulesOf(round({}))).toEqual({ counts: NO_COUNTS, bonus: false })
  })
  it("눈더미 3·경사판 2·굴 2쌍", () => {
    const tiles: Tiles = {
      snow: [1, 2, 3],
      slopes: [
        { cell: 4, color: 0, kind: "/" },
        { cell: 5, color: 1, kind: "\\" },
      ],
      tunnels: [
        [6, 7],
        [8, 9],
      ],
    }
    expect(rulesOf(round({ tiles }))).toEqual({ counts: { snow: 3, slope: 2, tunnel: 2 }, bonus: false })
  })
  it("보너스만", () => {
    expect(rulesOf(round({ bonus: true }))).toEqual({ counts: NO_COUNTS, bonus: true })
  })
})

describe("prepareRound", () => {
  const base = generateBoard(seeded(3))
  const iceBoard: IceBoard = {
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
  }
  const counts = { snow: 3, slope: 0, tunnel: 0 }
  it("해가 없으면 같은 목표·배치로 타일만 다시 만든다", async () => {
    const plan = nextRoundPlan(iceBoard, counts, seeded(9))
    const seen: Board[] = []
    const solveFn = async (b: Board) => {
      seen.push(b)
      return seen.length < 3 ? { moves: null } : { moves: [{ animal: 0, dir: 1 as const }] }
    }
    const r = await prepareRound(iceBoard, counts, solveFn, seeded(9))
    expect(seen).toHaveLength(3)
    expect(r.target).toBe(plan.target)
    expect(r.positions).toEqual(plan.positions)
    expect(r.moves).toEqual([{ animal: 0, dir: 1 }])
    expect(r.tiles).toEqual(seen[2].tiles)
    expect(r.tiles).not.toEqual(plan.tiles)
    expect(seen[0].tiles).toEqual(plan.tiles)
    // 새 타일에서 목표가 이미 풀렸거나 한 번에 닿는 경우는 버려진다
    for (const b of seen) expect(reachesWithin1(b, r.positions, base.targets[r.target]) || isSolved(base.targets[r.target], r.positions)).toBe(false)
  })
  it("끝내 해가 없으면 처음 계획과 moves null (재시도는 3번까지)", async () => {
    const plan = nextRoundPlan(iceBoard, counts, seeded(9))
    let calls = 0
    const r = await prepareRound(iceBoard, counts, async () => (calls++, { moves: null }), seeded(9))
    expect(calls).toBeLessThanOrEqual(4)
    expect(calls).toBeGreaterThanOrEqual(1)
    expect(r).toEqual({ ...plan, moves: null })
  })
  it("타일이 없으면 재시도하지 않는다", async () => {
    let calls = 0
    const r = await prepareRound(iceBoard, NO_COUNTS, async () => (calls++, { moves: null }), seeded(9))
    expect(calls).toBe(1)
    expect(r.moves).toBeNull()
    expect(r.tiles).toEqual(NO_TILES)
  })
  it("첫 시도에 해가 있으면 그대로", async () => {
    let calls = 0
    const r = await prepareRound(iceBoard, counts, async () => (calls++, { moves: [] }), seeded(9))
    expect(calls).toBe(1)
    expect(r.moves).toEqual([])
  })
})

describe("expandMove", () => {
  const others = [0, 255, 254, 253]
  const at = (cell: number) => [cell, ...others.slice(1)]
  it("타일이 없으면 끝 칸 프레임 하나", () => {
    expect(expandMove(emptyBoard, at(80), { animal: 0, dir: 1 })).toEqual([{ positions: at(95), teleport: false }])
  })
  it("경사판은 꺾이는 칸을 지나 끝 칸", () => {
    const board: Board = { ...emptyBoard, tiles: { snow: [], slopes: [{ cell: 85, color: 1, kind: "/" }], tunnels: [] } }
    expect(expandMove(board, at(80), { animal: 0, dir: 1 })).toEqual([
      { positions: at(85), teleport: false },
      { positions: at(5), teleport: false },
    ])
  })
  it("굴은 입구, 출구(teleport), 끝 칸", () => {
    const board: Board = { ...emptyBoard, tiles: { snow: [], slopes: [], tunnels: [[83, 90]] } }
    expect(expandMove(board, at(80), { animal: 0, dir: 1 })).toEqual([
      { positions: at(83), teleport: false },
      { positions: at(90), teleport: true },
      { positions: at(95), teleport: false },
    ])
  })
  it("출구에서 바로 멈추면 그 프레임이 teleport 로 하나", () => {
    const board: Board = { ...emptyBoard, tiles: { snow: [], slopes: [], tunnels: [[83, 95]] } }
    expect(expandMove(board, at(80), { animal: 0, dir: 1 })).toEqual([
      { positions: at(83), teleport: false },
      { positions: at(95), teleport: true },
    ])
  })
  it("제자리 이동은 프레임이 없다", () => {
    expect(expandMove(emptyBoard, at(95), { animal: 0, dir: 1 })).toEqual([])
  })
})

describe("replayFrames with tiles", () => {
  it("마지막 위치는 applyMoves", () => {
    const board: Board = { ...emptyBoard, tiles: { snow: [], slopes: [], tunnels: [[83, 90]] } }
    const moves: Move[] = [
      { animal: 0, dir: 1 },
      { animal: 0, dir: 3 },
    ]
    const frames = replayFrames(board, [80, 255, 254, 253], moves)
    expect(frames[frames.length - 1].positions).toEqual(applyMoves(board, [80, 255, 254, 253], moves))
    expect(frames.some((f) => f.teleport)).toBe(true)
  })
})

describe("resultLine bonus", () => {
  it("보너스를 받았으면 문구", () => {
    expect(resultLine(round({ outcome: "success", demo: demo(3), solution_len: 3, bonus: true, bonus_awarded: true }))).toBe("최단 해! 보너스 +1")
  })
})

describe("continuesMove", () => {
  const start = [80, 255, 254, 253]
  const tiled = (tiles: Tiles): Board => ({ ...emptyBoard, tiles })
  const flags = (board: Board, moves: Move[]) => {
    const frames = replayFrames(board, start, moves)
    return frames.map((_, i) => continuesMove(board, frames, i))
  }
  it("타일이 없으면 모든 프레임이 새 이동", () => {
    expect(flags(emptyBoard, [{ animal: 0, dir: 1 }, { animal: 0, dir: 2 }, { animal: 3, dir: 3 }])).toEqual([false, false, false, false])
  })
  it("다른 색 경사판에서 꺾인 구간은 이어지고, 다음 이동은 새 이동", () => {
    const board = tiled({ snow: [], slopes: [{ cell: 85, color: 1, kind: "/" }], tunnels: [] })
    // 80 → 85(꺾임) → 5, 그다음 왼쪽으로 0
    expect(flags(board, [{ animal: 0, dir: 1 }, { animal: 0, dir: 3 }])).toEqual([false, false, true, false])
  })
  it("같은 색 경사판 칸에서 출발하면 새 이동", () => {
    const board = tiled({ snow: [], slopes: [{ cell: 85, color: 0, kind: "/" }], tunnels: [] })
    const frames = [start, [85, 255, 254, 253], [245, 255, 254, 253]].map((positions) => ({ positions, teleport: false }))
    expect(continuesMove(board, frames, 2)).toBe(false)
  })
  it("굴 출구와 나와서 계속 미끄러지는 구간은 이어진다", () => {
    const board = tiled({ snow: [], slopes: [], tunnels: [[83, 90]] })
    // 80 → 83(입구) → 90(출구) → 95, 그다음 왼쪽: 90(입구) → 83(출구) → 80
    expect(flags(board, [{ animal: 0, dir: 1 }, { animal: 0, dir: 3 }])).toEqual([false, false, true, true, false, true, true])
  })
  it("굴 출구에서 멈춘 뒤 다른 방향으로 움직이면 새 이동", () => {
    const board = tiled({ snow: [], slopes: [], tunnels: [[83, 95]] })
    expect(flags(board, [{ animal: 0, dir: 1 }, { animal: 0, dir: 2 }])).toEqual([false, false, true, false])
  })
  it("다른 동물이 움직이면 새 이동", () => {
    const board = tiled({ snow: [], slopes: [], tunnels: [[83, 95]] })
    expect(flags(board, [{ animal: 0, dir: 1 }, { animal: 3, dir: 3 }])).toEqual([false, false, true, false])
  })
  it("범위 밖은 false", () => {
    const frames = replayFrames(emptyBoard, start, [{ animal: 0, dir: 1 }])
    expect(continuesMove(emptyBoard, frames, 5)).toBe(false)
    expect(continuesMove(emptyBoard, frames, 0)).toBe(false)
  })
})

describe("bonusLabel", () => {
  it("개수에 따라", () => {
    expect(bonusLabel(0)).toBe("")
    expect(bonusLabel(1)).toBe("+1 보너스")
    expect(bonusLabel(2)).toBe("+1 보너스 ×2")
  })
})
