import { describe, expect, it } from "vitest"
import {
  CELLS,
  CENTER,
  SIZE,
  TILE_MAX,
  applyMove,
  applyMoves,
  generateBoard,
  generateTiles,
  isSolved,
  planRound,
  randomPositions,
  slide,
  type Board,
  type Dir,
  type Move,
  type Positions,
  type Target,
  type Tiles,
} from "./ice-slide"
import { fastSlide, pathSlide, pathTable, slideTable, solve } from "./ice-slide-solver"

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const DX = [0, 1, 0, -1]
const DY = [-1, 0, 1, 0]
const DIRS: Dir[] = [0, 1, 2, 3]

function addWall(walls: number[], cell: number, dir: Dir) {
  const x = cell % SIZE
  const y = Math.floor(cell / SIZE)
  walls[cell] |= 1 << dir
  const nx = x + DX[dir]
  const ny = y + DY[dir]
  if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) {
    walls[ny * SIZE + nx] |= 1 << ((dir + 2) % 4)
  }
}

/** 가장자리와 가운데 막힌 칸만 있는 보드 */
function emptyBoard(): Board {
  const walls = new Array<number>(CELLS).fill(0)
  for (let i = 0; i < SIZE; i++) {
    addWall(walls, i, 0)
    addWall(walls, (SIZE - 1) * SIZE + i, 2)
    addWall(walls, i * SIZE, 3)
    addWall(walls, i * SIZE + SIZE - 1, 1)
  }
  for (const c of CENTER) for (const d of DIRS) addWall(walls, c, d)
  return { walls, targets: [] }
}

const at = (x: number, y: number) => y * SIZE + x

/** 경로가 한 걸음도 제자리 이동 없이 실제로 목표를 푸는가 */
function expectValidPath(board: Board, positions: Positions, target: Target, moves: Move[]) {
  let cur = positions
  for (const m of moves) {
    const next = applyMove(board, cur, m)
    expect(next).not.toBeNull()
    cur = next!
  }
  expect(isSolved(target, cur)).toBe(true)
  expect(isSolved(target, applyMoves(board, positions, moves))).toBe(true)
}

/** 정규화 없이 모든 위치를 그대로 기억하는 단순 BFS (길이만) */
function naiveShortest(board: Board, positions: Positions, target: Target, maxDepth: number): number | null {
  if (isSolved(target, positions)) return 0
  const seen = new Set<string>([positions.join(",")])
  let frontier: Positions[] = [positions]
  for (let depth = 1; depth <= maxDepth; depth++) {
    const next: Positions[] = []
    for (const p of frontier) {
      for (let animal = 0; animal < 4; animal++) {
        for (const dir of DIRS) {
          const child = applyMove(board, p, { animal, dir })
          if (!child) continue
          if (isSolved(target, child)) return depth
          const key = child.join(",")
          if (seen.has(key)) continue
          seen.add(key)
          next.push(child)
        }
      }
    }
    frontier = next
  }
  return null
}

describe("fastSlide", () => {
  it("slide와 항상 같은 칸에 멈춘다", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = mulberry32(seed)
      const board = seed === 1 ? emptyBoard() : generateBoard(rng)
      const table = slideTable(board)
      for (let k = 0; k < 200; k++) {
        const positions = randomPositions(rng)
        for (let animal = 0; animal < 4; animal++) {
          for (const dir of DIRS) {
            expect(fastSlide(table, positions, animal, dir)).toBe(slide(board, positions, animal, dir))
          }
        }
      }
    }
  })
})

describe("solve", () => {
  it("이미 도착해 있으면 0번", () => {
    const b = emptyBoard()
    expect(solve(b, [5, 40, 60, 80], { cell: 5, color: 0, shape: 0 }).moves).toEqual([])
  })

  it("한 번", () => {
    const b = emptyBoard()
    const target: Target = { cell: at(15, 0), color: 0, shape: 0 }
    const positions = [at(0, 0), at(3, 5), at(10, 10), at(4, 12)]
    expect(solve(b, positions, target).moves).toEqual([{ animal: 0, dir: 1 }])
  })

  it("다른 동물을 벽으로 써야 하는 2번", () => {
    // 여우 (0,15)는 오른쪽으로 끝까지 미끄러진다. 개구리를 (6,15)로 내려 벽으로 써야 (5,15)에 선다
    const b = emptyBoard()
    const target: Target = { cell: at(5, 15), color: 0, shape: 1 }
    const positions = [at(0, 15), at(6, 3), at(12, 2), at(13, 2)]
    const { moves } = solve(b, positions, target)
    expect(moves).toEqual([
      { animal: 1, dir: 2 },
      { animal: 0, dir: 1 },
    ])
  })

  it("손으로 만든 보드의 알려진 최소 횟수", () => {
    // 여우 (0,0)에서 (5,15)까지: 개구리를 받침으로 옮긴 뒤 여우가 두 번 → 최소 3번
    const b = emptyBoard()
    const target: Target = { cell: at(5, 15), color: 0, shape: 1 }
    const positions = [at(0, 0), at(6, 3), at(12, 2), at(13, 2)]
    const { moves } = solve(b, positions, target)
    expect(moves).not.toBeNull()
    expect(moves!.length).toBe(3)
    expectValidPath(b, positions, target, moves!)
    expect(naiveShortest(b, positions, target, 4)).toBe(3)
  })

  it("무지개 목표는 아무 동물이나", () => {
    const b = emptyBoard()
    const positions = [at(0, 0), at(5, 3), at(12, 2), at(13, 2)]
    const rainbow: Target = { cell: at(5, 15), color: null, shape: null }
    expect(solve(b, positions, rainbow).moves).toEqual([{ animal: 1, dir: 2 }])
    // 같은 칸이 여우 목표면 한 번으로는 안 된다
    const fox = solve(b, positions, { cell: at(5, 15), color: 0, shape: 0 }).moves
    expect(fox).not.toBeNull()
    expect(fox!.length).toBeGreaterThan(1)
  })

  it("깊이 상한을 넘으면 null", () => {
    const b = emptyBoard()
    const target: Target = { cell: at(5, 15), color: 0, shape: 1 }
    const p = [at(0, 15), at(6, 3), at(12, 2), at(13, 2)]
    expect(solve(b, p, target, { maxDepth: 1 }).moves).toBeNull()
    expect(solve(b, p, target, { maxDepth: 2 }).moves).toHaveLength(2)
  })

  it("방문 상태 상한을 넘으면 null", () => {
    const b = emptyBoard()
    const target: Target = { cell: at(5, 15), color: 0, shape: 1 }
    const p = [at(0, 0), at(6, 3), at(12, 2), at(13, 2)]
    expect(solve(b, p, target, { maxStates: 10 }).moves).toBeNull()
  })

  it("작은 깊이에서 정규화 없는 단순 BFS와 같은 최소 횟수", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const rng = mulberry32(1000 + seed)
      const board = generateBoard(rng)
      const { target, positions } = planRound(board, { positions: null, mode: "random", used: [] }, rng)
      const t = board.targets[target]
      const got = solve(board, positions, t, { maxDepth: 3 }).moves
      expect(got === null ? null : got.length).toBe(naiveShortest(board, positions, t, 3))
    }
  })

  it("반환한 경로는 항상 실제로 푼다 (generateBoard + planRound 시드 30개)", () => {
    let solved = 0
    for (let seed = 1; seed <= 30; seed++) {
      const rng = mulberry32(seed)
      const board = generateBoard(rng)
      const { target, positions } = planRound(board, { positions: null, mode: "random", used: [] }, rng)
      const t = board.targets[target]
      const { moves } = solve(board, positions, t)
      if (moves === null) continue
      solved++
      expect(moves.length).toBeLessThanOrEqual(12)
      expectValidPath(board, positions, t, moves)
    }
    expect(solved).toBeGreaterThan(20)
  }, 60_000)
})

/** 타일 있는 무작위 라운드: 보드·타일·시작 배치·목표 */
function tiledRound(seed: number) {
  const rng = mulberry32(seed)
  const board = generateBoard(rng)
  const { target, positions, tiles } = planRound(
    board,
    { positions: null, mode: "random", used: [], counts: TILE_MAX },
    rng,
  )
  const tiled: Board = { ...board, tiles }
  return { board: tiled, positions, target: board.targets[target] }
}

/** 동물 하나를 타일 칸(경사판·굴 끝) 위나 바로 옆에 일부러 둔 배치 */
function positionsNearTiles(tiles: Tiles, rng: () => number): Positions {
  const spots = [...tiles.slopes.map((s) => s.cell), ...tiles.tunnels.flat(), ...tiles.snow]
  const p = randomPositions(rng)
  if (spots.length === 0) return p
  const near = (cell: number) => {
    const opts = [cell]
    const x = cell % SIZE
    const y = Math.floor(cell / SIZE)
    for (const d of DIRS) {
      const nx = x + DX[d]
      const ny = y + DY[d]
      if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) opts.push(ny * SIZE + nx)
    }
    return opts[Math.floor(rng() * opts.length)]
  }
  // 동물 1~3마리를 타일 근처로 옮긴다 (서로 겹치거나 가운데면 그대로 둔다)
  const k = 1 + Math.floor(rng() * 3)
  for (let i = 0; i < k; i++) {
    const animal = Math.floor(rng() * 4)
    const cell = near(spots[Math.floor(rng() * spots.length)])
    if (CENTER.includes(cell) || p.includes(cell)) continue
    p[animal] = cell
  }
  return p
}

describe("pathSlide (타일 보드)", () => {
  it("타일 보드에서 내부 미끄러짐이 slide 와 같다 (시드 30개 × generateTiles TILE_MAX × 무작위 위치 200 × 16이동, 경사판·굴 옆 칸에 동물을 일부러 둔 위치 포함)", () => {
    let nearChecked = 0
    for (let seed = 1; seed <= 30; seed++) {
      const rng = mulberry32(500 + seed)
      const plain = generateBoard(rng)
      const tiles = generateTiles(plain, randomPositions(rng), TILE_MAX, rng)
      expect(tiles.snow.length + tiles.slopes.length + tiles.tunnels.length).toBeGreaterThan(0)
      const board: Board = { ...plain, tiles }
      const table = pathTable(board)
      for (let k = 0; k < 200; k++) {
        const positions = k % 2 === 0 ? randomPositions(rng) : positionsNearTiles(tiles, rng)
        if (k % 2 === 1) nearChecked++
        for (let animal = 0; animal < 4; animal++) {
          for (const dir of DIRS) {
            expect(pathSlide(table, positions, animal, dir)).toBe(slide(board, positions, animal, dir))
          }
        }
      }
    }
    expect(nearChecked).toBe(3000)
  })

  it("굴이 끝없는 고리를 만들어도 1024 안전장치까지 slide 와 같은 칸", () => {
    // 같은 줄의 굴 두 끝: 왼쪽으로 가면 (4,10) → (14,10) → 다시 (4,10) …
    const board: Board = { ...emptyBoard(), tiles: { snow: [], slopes: [], tunnels: [[at(4, 10), at(14, 10)]] } }
    const table = pathTable(board)
    const rng = mulberry32(77)
    const cases: Positions[] = [
      [at(8, 10), at(0, 0), at(15, 0), at(0, 15)],
      [at(8, 10), at(11, 10), at(15, 0), at(0, 15)],
      [at(8, 10), at(14, 10), at(15, 0), at(0, 15)],
      [at(8, 10), at(15, 10), at(2, 10), at(0, 15)],
    ]
    for (let k = 0; k < 100; k++) {
      const p = randomPositions(rng)
      p[0] = at(5 + Math.floor(rng() * 9), 10)
      if (new Set(p).size === 4) cases.push(p)
    }
    for (const p of cases) {
      for (let animal = 0; animal < 4; animal++) {
        for (const dir of DIRS) {
          expect(pathSlide(table, p, animal, dir)).toBe(slide(board, p, animal, dir))
        }
      }
    }
  })
})

describe("solve (타일 보드)", () => {
  it("눈더미 덕분에 짧아지는 손 배치의 최소 횟수", () => {
    // 타일 없이는 3번 (위 "손으로 만든 보드의 알려진 최소 횟수"). (5,0) 눈더미에 멈춘 뒤 아래로 → 2번
    const target: Target = { cell: at(5, 15), color: 0, shape: 1 }
    const positions = [at(0, 0), at(6, 3), at(12, 2), at(13, 2)]
    const b: Board = { ...emptyBoard(), tiles: { snow: [at(5, 0)], slopes: [], tunnels: [] } }
    const { moves } = solve(b, positions, target)
    expect(moves).toEqual([
      { animal: 0, dir: 1 },
      { animal: 0, dir: 2 },
    ])
    expectValidPath(b, positions, target, moves!)
    expect(naiveShortest(b, positions, target, 3)).toBe(2)
  })

  it("경사판으로 꺾어야만 닿는 손 배치의 최소 횟수", () => {
    // 여우가 오른쪽으로 가다 (5,0)의 개구리색 "\\" 경사판에서 아래로 꺾여 (5,15)까지 → 1번
    const target: Target = { cell: at(5, 15), color: 0, shape: 1 }
    const positions = [at(0, 0), at(12, 2), at(13, 2), at(14, 2)]
    const slopeBoard = (color: number): Board => ({
      ...emptyBoard(),
      tiles: { snow: [], slopes: [{ cell: at(5, 0), color, kind: "\\" }], tunnels: [] },
    })
    const b = slopeBoard(1)
    expect(solve(b, positions, target).moves).toEqual([{ animal: 0, dir: 1 }])
    // 여우색 경사판은 평범한 칸이라 한 번으로는 안 된다
    const own = solve(slopeBoard(0), positions, target).moves
    expect(own === null || own.length > 1).toBe(true)
    const none = solve(emptyBoard(), positions, target).moves
    expect(none === null || none.length > 1).toBe(true)
    // 꺾인 칸 바로 다음에 동물이 있으면 경사판 앞에서 멈춘다 → 1번으로는 안 된다
    const blockedP = [at(0, 0), at(5, 1), at(13, 2), at(14, 2)]
    const blocked = solve(b, blockedP, target).moves
    expect(blocked).not.toBeNull()
    expect(blocked!.length).toBeGreaterThan(1)
    expectValidPath(b, blockedP, target, blocked!)
    expect(naiveShortest(b, blockedP, target, 4)).toBe(blocked!.length)
  })

  it("굴을 지나야만 닿는 손 배치의 최소 횟수", () => {
    // 여우가 오른쪽으로 (3,0) 굴에 들어가 (5,12)로 나와 오른쪽 끝 (15,12)까지 → 1번
    const target: Target = { cell: at(15, 12), color: 0, shape: 2 }
    const positions = [at(0, 0), at(12, 2), at(13, 2), at(14, 2)]
    const b: Board = { ...emptyBoard(), tiles: { snow: [], slopes: [], tunnels: [[at(3, 0), at(5, 12)]] } }
    expect(solve(b, positions, target).moves).toEqual([{ animal: 0, dir: 1 }])
    const none = solve(emptyBoard(), positions, target).moves
    expect(none === null || none.length > 1).toBe(true)
    // 출구에 동물이 서 있으면 입구 앞 (2,0)에서 멈춘다
    const blockedP = [at(0, 0), at(5, 12), at(13, 2), at(14, 2)]
    const blocked = solve(b, blockedP, target).moves
    expect(blocked).not.toBeNull()
    expect(blocked!.length).toBeGreaterThan(1)
    expectValidPath(b, blockedP, target, blocked!)
    expect(naiveShortest(b, blockedP, target, 4)).toBe(blocked!.length)
  })

  it("타일 보드 30개: 반환 경로는 applyMove 가 매 단계 null 이 아니고 끝 상태 isSolved", () => {
    let solved = 0
    for (let seed = 1; seed <= 30; seed++) {
      const { board, positions, target } = tiledRound(seed)
      const { moves } = solve(board, positions, target)
      if (moves === null) continue
      solved++
      expect(moves.length).toBeLessThanOrEqual(12)
      expectValidPath(board, positions, target, moves)
    }
    expect(solved).toBeGreaterThan(20)
  }, 60_000)

  it("타일 보드에서 정규화 없는 단순 BFS 와 길이가 같다 (깊이 5까지, 시드 40개)", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { board, positions, target } = tiledRound(2000 + seed)
      const got = solve(board, positions, target, { maxDepth: 5 }).moves
      expect(got === null ? null : got.length).toBe(naiveShortest(board, positions, target, 5))
    }
  }, 60_000)
})
