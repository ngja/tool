import { describe, expect, it } from "vitest"
import {
  ANIMAL_COUNT,
  CELLS,
  CENTER,
  CENTER_RING,
  NO_COUNTS,
  NO_TILES,
  SIZE,
  TILE_MAX,
  WALL,
  applyMove,
  applyMoves,
  generateBoard,
  generateTiles,
  isSolved,
  planRound,
  randomPositions,
  reachesWithin1,
  slide,
  slidePath,
  type Board,
  type Dir,
  type Positions,
  type TileCounts,
  type Tiles,
} from "./ice-slide"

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

function emptyBoard(): Board {
  const walls = new Array<number>(CELLS).fill(0)
  for (let i = 0; i < SIZE; i++) {
    addWall(walls, i, 0)
    addWall(walls, (SIZE - 1) * SIZE + i, 2)
    addWall(walls, i * SIZE, 3)
    addWall(walls, i * SIZE + SIZE - 1, 1)
  }
  for (const c of CENTER) for (const d of [0, 1, 2, 3] as Dir[]) addWall(walls, c, d)
  // 목표는 아무 칸 17개
  const targets = Array.from({ length: 17 }, (_, i) => ({
    cell: 17 + i * 3,
    color: i < 16 ? i % 4 : null,
    shape: i < 16 ? Math.floor(i / 4) : null,
  }))
  return { walls, targets }
}

const FAR: Positions = [0, 255, 254, 253]

describe("slide", () => {
  it("가장자리 벽까지 미끄러진다", () => {
    const b = emptyBoard()
    expect(slide(b, FAR, 0, 1)).toBe(15)
    expect(slide(b, FAR, 0, 2)).toBe(240)
  })
  it("다른 동물 앞에서 멈춘다", () => {
    expect(slide(emptyBoard(), [0, 5, 254, 253], 0, 1)).toBe(4)
  })
  it("벽 비트에서 멈추고 이웃 칸 벽도 막는다", () => {
    const b = emptyBoard()
    b.walls[3] |= WALL.right
    b.walls[4] |= WALL.left
    expect(slide(b, FAR, 0, 1)).toBe(3)
    expect(slide(b, [7, 255, 254, 253], 0, 3)).toBe(4)
  })
  it("가운데 막힌 칸에 들어가지 않는다", () => {
    expect(slide(emptyBoard(), [7, 255, 254, 253], 0, 2)).toBe(103)
  })
})

describe("applyMove / applyMoves", () => {
  it("제자리면 null", () => {
    expect(applyMove(emptyBoard(), [0, 1, 254, 253], { animal: 0, dir: 3 })).toBeNull()
  })
  it("applyMoves: 제자리 이동은 건너뛴다", () => {
    const r = applyMoves(emptyBoard(), [0, 255, 254, 253], [
      { animal: 0, dir: 3 },
      { animal: 0, dir: 1 },
    ])
    expect(r).toEqual([15, 255, 254, 253])
  })
})

describe("isSolved", () => {
  it("색 목표는 그 동물만, 무지개는 아무 동물", () => {
    expect(isSolved({ cell: 5, color: 1, shape: 0 }, [5, 0, 2, 3])).toBe(false)
    expect(isSolved({ cell: 5, color: 1, shape: 0 }, [0, 5, 2, 3])).toBe(true)
    expect(isSolved({ cell: 5, color: null, shape: null }, [0, 1, 5, 3])).toBe(true)
  })
})

describe("reachesWithin1", () => {
  it("서 있음 / 한 번 / 두 번", () => {
    const b = emptyBoard()
    // 서 있음
    expect(reachesWithin1(b, [15, 255, 254, 253], { cell: 15, color: 0, shape: 0 })).toBe(true)
    // 한 번: (0,0) 오른쪽 끝 = 15
    expect(reachesWithin1(b, FAR, { cell: 15, color: 0, shape: 0 })).toBe(true)
    // 두 번: 위쪽 끝 (0,0)에서 (15, 15) 까지는 두 번 필요
    expect(reachesWithin1(b, FAR, { cell: 255 - 1, color: 0, shape: 0 })).toBe(false)
  })
})

describe("generateBoard", () => {
  it("불변식 (시드 200개)", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const b = generateBoard(mulberry32(seed))
      expect(b.walls).toHaveLength(256)
      for (let c = 0; c < CELLS; c++) {
        const w = b.walls[c]
        expect(w).toBeGreaterThanOrEqual(0)
        expect(w).toBeLessThanOrEqual(15)
        const x = c % SIZE
        const y = Math.floor(c / SIZE)
        if (x === 0) expect(w & WALL.left).toBeTruthy()
        if (x === SIZE - 1) expect(w & WALL.right).toBeTruthy()
        if (y === 0) expect(w & WALL.up).toBeTruthy()
        if (y === SIZE - 1) expect(w & WALL.down).toBeTruthy()
        if (x < SIZE - 1) {
          expect(!!(w & WALL.right)).toBe(!!(b.walls[c + 1] & WALL.left))
        }
        if (y < SIZE - 1) {
          expect(!!(w & WALL.down)).toBe(!!(b.walls[c + SIZE] & WALL.up))
        }
      }
      // CENTER 밖에서 어느 방향으로 미끄러져도 CENTER 에 멈추지 않음
      const park: Positions = [-1, -2, -3, -4]
      for (let c = 0; c < CELLS; c++) {
        if (CENTER.includes(c)) continue
        for (const d of [0, 1, 2, 3] as Dir[]) {
          const pos: Positions = [c, ...park.slice(1)]
          expect(CENTER.includes(slide(b, pos, 0, d))).toBe(false)
        }
      }
      // 목표
      expect(b.targets).toHaveLength(17)
      expect(new Set(b.targets.map((t) => t.cell)).size).toBe(17)
      const combos = new Set<string>()
      let rainbow = 0
      for (const t of b.targets) {
        expect(CENTER.includes(t.cell)).toBe(false)
        if (t.color === null) {
          expect(t.shape).toBeNull()
          rainbow++
        } else {
          expect(t.color).toBeGreaterThanOrEqual(0)
          expect(t.color).toBeLessThan(4)
          expect(t.shape).toBeGreaterThanOrEqual(0)
          expect(t.shape).toBeLessThan(4)
          combos.add(`${t.color}-${t.shape}`)
        }
        const w = b.walls[t.cell]
        expect([3, 6, 12, 9]).toContain(w) // 수직인 두 방향만
        for (const u of b.targets) {
          if (u === t) continue
          const dx = Math.abs((u.cell % SIZE) - (t.cell % SIZE))
          const dy = Math.abs(Math.floor(u.cell / SIZE) - Math.floor(t.cell / SIZE))
          expect(dx + dy).toBeGreaterThan(1)
        }
      }
      expect(rainbow).toBe(1)
      expect(combos.size).toBe(16)
    }
  })
})

describe("무지개 목표 위치", () => {
  it("사분면이 시드마다 달라지고, 5개가 있는 사분면이 무지개의 사분면이다", () => {
    const seen = new Set<number>()
    for (let seed = 1; seed <= 200; seed++) {
      const b = generateBoard(mulberry32(seed))
      const count = [0, 0, 0, 0]
      let rq = -1
      for (const t of b.targets) {
        const q = (t.cell % SIZE < 8 ? 0 : 1) + (Math.floor(t.cell / SIZE) < 8 ? 0 : 2)
        count[q]++
        if (t.color === null) rq = q
      }
      expect(count[rq]).toBe(5)
      expect(count.filter((n) => n === 4)).toHaveLength(3)
      seen.add(rq)
    }
    expect(seen.size).toBe(4)
  })
})

describe("randomPositions", () => {
  it("서로 다르고 CENTER 아님 (시드 200개)", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const p = randomPositions(mulberry32(seed))
      expect(p).toHaveLength(ANIMAL_COUNT)
      expect(new Set(p).size).toBe(ANIMAL_COUNT)
      for (const c of p) {
        expect(c).toBeGreaterThanOrEqual(0)
        expect(c).toBeLessThan(CELLS)
        expect(CENTER.includes(c)).toBe(false)
      }
    }
  })
})

describe("planRound", () => {
  const board = generateBoard(mulberry32(7))
  const start: Positions = [0, 15, 240, 255]

  it("쓴 목표와 이미 서 있는 목표와 한 번에 닿는 목표는 고르지 않는다", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const used = [0, 3, 5, 9]
      const r = planRound(board, { positions: start, mode: "carry", used }, mulberry32(seed))
      expect(used).not.toContain(r.target)
      expect(reachesWithin1(board, r.positions, board.targets[r.target])).toBe(false)
    }
  })

  it("carry 는 위치를 그대로, random 은 새로 뽑고, 첫 라운드(null)는 무작위", () => {
    const carry = planRound(board, { positions: start, mode: "carry", used: [] }, mulberry32(1))
    expect(carry.positions).toEqual(start)
    const random = planRound(board, { positions: start, mode: "random", used: [] }, mulberry32(1))
    expect(random.positions).not.toEqual(start)
    expect(new Set(random.positions).size).toBe(4)
    const first = planRound(board, { positions: null, mode: "carry", used: [] }, mulberry32(1))
    expect(first.positions).toHaveLength(4)
    expect(new Set(first.positions).size).toBe(4)
    for (const c of first.positions) expect(CENTER.includes(c)).toBe(false)
  })

  it("planRound 남은 목표에 모두 서 있으면 다시 배치", () => {
    const used = board.targets.map((_, i) => i).filter((i) => i !== 4)
    const t = board.targets[4]
    const animal = t.color ?? 0
    const standing = [...start]
    standing[animal] = t.cell
    // 다른 동물이 목표 칸과 겹치지 않게
    for (let i = 0; i < 4; i++) if (i !== animal && standing[i] === t.cell) standing[i] = 100
    expect(isSolved(t, standing)).toBe(true)
    const r = planRound(board, { positions: standing, mode: "carry", used }, mulberry32(3))
    expect(r.target).toBe(4)
    expect(r.positions).not.toEqual(standing)
    expect(isSolved(t, r.positions)).toBe(false)
  })
})

// ---------- 특수 타일 ----------

/** 타일을 넣기 전의 slide (비교 기준) */
function legacySlide(board: Board, positions: Positions, animal: number, dir: Dir): number {
  let cell = positions[animal]
  const bit = 1 << dir
  for (;;) {
    if (board.walls[cell] & bit) return cell
    const x = (cell % SIZE) + DX[dir]
    const y = Math.floor(cell / SIZE) + DY[dir]
    if (!(x >= 0 && x < SIZE && y >= 0 && y < SIZE)) return cell
    const next = y * SIZE + x
    for (let i = 0; i < positions.length; i++) {
      if (i !== animal && positions[i] === next) return cell
    }
    cell = next
  }
}

const tiles = (t: Partial<Tiles>): Tiles => ({ snow: [], slopes: [], tunnels: [], ...t })
const withTiles = (t: Partial<Tiles>): Board => ({ ...emptyBoard(), tiles: tiles(t) })
const cellOf = (x: number, y: number) => y * SIZE + x
const STEP = [-SIZE, 1, SIZE, -1]

describe("slidePath / 특수 타일", () => {
  it("타일 없음: slide 결과가 기존과 같다 (시드 보드 20개 × 무작위 위치·이동 200회)", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const rng = mulberry32(seed * 101)
      const b = generateBoard(rng)
      const b2: Board = { ...b, tiles: NO_TILES }
      for (let i = 0; i < 200; i++) {
        const pos = randomPositions(rng)
        const animal = Math.floor(rng() * 4)
        const dir = Math.floor(rng() * 4) as Dir
        const want = legacySlide(b, pos, animal, dir)
        expect(slide(b, pos, animal, dir)).toBe(want)
        expect(slide(b2, pos, animal, dir)).toBe(want)
        const p = slidePath(b, pos, animal, dir)
        expect(p).toEqual({ end: want, waypoints: [], looped: false })
      }
    }
  })

  it("눈더미: 들어가면 멈춘다", () => {
    const b = withTiles({ snow: [5] })
    expect(slidePath(b, FAR, 0, 1)).toEqual({ end: 5, waypoints: [], looped: false })
  })

  it("눈더미 칸에서 출발하면 그냥 미끄러진다", () => {
    const b = withTiles({ snow: [5] })
    expect(slide(b, [5, 255, 254, 253], 0, 1)).toBe(15)
  })

  it("경사판 / : 오른쪽으로 가다 위로 꺾인다, waypoints 에 경사판 칸", () => {
    const b = withTiles({ slopes: [{ cell: cellOf(6, 5), color: 1, kind: "/" }] })
    expect(slidePath(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toEqual({
      end: cellOf(6, 0),
      waypoints: [{ cell: cellOf(6, 5), teleport: false }],
      looped: false,
    })
  })

  it("경사판 / 와 \\ : 네 방향 꺾임 표", () => {
    const s = cellOf(4, 4)
    // 경사판에서 각 방향으로 끝까지 간 칸
    const edge = [cellOf(4, 0), cellOf(15, 4), cellOf(4, 15), cellOf(0, 4)]
    const table: Record<"/" | "\\", Dir[]> = { "/": [1, 0, 3, 2], "\\": [3, 2, 1, 0] }
    for (const kind of ["/", "\\"] as const) {
      const b = withTiles({ slopes: [{ cell: s, color: 2, kind }] })
      for (const d of [0, 1, 2, 3] as Dir[]) {
        const start = s - 2 * STEP[d]
        const p = slidePath(b, [start, 255, 254, 253], 0, d)
        expect(p.end, `${kind} ${d}`).toBe(edge[table[kind][d]])
        expect(p.waypoints).toEqual([{ cell: s, teleport: false }])
      }
    }
  })

  it("같은 색 동물은 경사판을 통과하고 그 칸에 멈출 수도 있다", () => {
    const slopeCell = cellOf(6, 5)
    const b = withTiles({ slopes: [{ cell: slopeCell, color: 0, kind: "/" }] })
    expect(slidePath(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toEqual({
      end: cellOf(15, 5),
      waypoints: [],
      looped: false,
    })
    // 바로 다음 칸에 다른 동물 → 경사판 칸에 멈춤
    expect(slide(b, [cellOf(0, 5), slopeCell + 1, 254, 253], 0, 1)).toBe(slopeCell)
  })

  it("꺾인 다음 칸이 벽/동물이면 경사판 직전 칸에서 멈춘다", () => {
    const slopeCell = cellOf(6, 5)
    const b = withTiles({ slopes: [{ cell: slopeCell, color: 1, kind: "/" }] })
    addWall(b.walls, slopeCell, 0)
    expect(slidePath(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toEqual({
      end: slopeCell - 1,
      waypoints: [],
      looped: false,
    })
    const b2 = withTiles({ slopes: [{ cell: slopeCell, color: 1, kind: "/" }] })
    expect(slide(b2, [cellOf(0, 5), slopeCell - SIZE, 254, 253], 0, 1)).toBe(slopeCell - 1)
  })

  it("얼음굴: 반대쪽 굴에서 같은 방향으로 계속, waypoints = [입구, 출구]", () => {
    const a = cellOf(3, 5)
    const z = cellOf(10, 12)
    const b = withTiles({ tunnels: [[a, z]] })
    expect(slidePath(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toEqual({
      end: cellOf(15, 12),
      waypoints: [
        { cell: a, teleport: false },
        { cell: z, teleport: true },
      ],
      looped: false,
    })
    // 반대 방향(출구 쪽에서 들어가도 이어짐)
    expect(slide(b, [cellOf(15, 12), 0, 254, 253], 0, 3)).toBe(cellOf(0, 5))
  })

  it("얼음굴 두 쌍: 같은 쌍끼리만 이어진다", () => {
    const b = withTiles({
      tunnels: [
        [cellOf(3, 5), cellOf(10, 12)],
        [cellOf(2, 2), cellOf(6, 14)],
      ],
    })
    expect(slide(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toBe(cellOf(15, 12))
    const p = slidePath(b, [cellOf(0, 2), 255, 254, 253], 0, 1)
    expect(p.end).toBe(cellOf(15, 14))
    expect(p.waypoints).toEqual([
      { cell: cellOf(2, 2), teleport: false },
      { cell: cellOf(6, 14), teleport: true },
    ])
  })

  it("경사판 두 개를 차례로 지나며 두 번 꺾인다", () => {
    const b = withTiles({
      slopes: [
        { cell: cellOf(6, 5), color: 1, kind: "/" },
        { cell: cellOf(6, 2), color: 2, kind: "\\" },
      ],
    })
    expect(slidePath(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toEqual({
      end: cellOf(0, 2),
      waypoints: [
        { cell: cellOf(6, 5), teleport: false },
        { cell: cellOf(6, 2), teleport: false },
      ],
      looped: false,
    })
  })

  it("얼음굴: 출구 앞이 막히면 출구 칸에서 멈춘다", () => {
    const a = cellOf(3, 5)
    // 출구가 오른쪽 가장자리
    const b = withTiles({ tunnels: [[a, cellOf(15, 12)]] })
    expect(slide(b, [cellOf(0, 5), 255, 254, 253], 0, 1)).toBe(cellOf(15, 12))
    // 출구 바로 앞에 다른 동물
    const z = cellOf(10, 12)
    const b2 = withTiles({ tunnels: [[a, z]] })
    expect(slidePath(b2, [cellOf(0, 5), z + 1, 254, 253], 0, 1)).toEqual({
      end: z,
      waypoints: [
        { cell: a, teleport: false },
        { cell: z, teleport: true },
      ],
      looped: false,
    })
  })

  it("얼음굴: 출구에 다른 동물이 있으면 입구 직전 칸에서 멈춘다", () => {
    const a = cellOf(3, 5)
    const z = cellOf(10, 12)
    const b = withTiles({ tunnels: [[a, z]] })
    expect(slidePath(b, [cellOf(0, 5), z, 254, 253], 0, 1)).toEqual({
      end: a - 1,
      waypoints: [],
      looped: false,
    })
  })

  it("얼음굴 칸에서 출발하면 굴을 타지 않는다", () => {
    const a = cellOf(3, 5)
    const b = withTiles({ tunnels: [[a, cellOf(10, 12)]] })
    expect(slidePath(b, [a, 255, 254, 253], 0, 1)).toEqual({
      end: cellOf(15, 5),
      waypoints: [],
      looped: false,
    })
  })

  it("고리 배치에서 looped = true 이고 멈춘다 (1024 안전장치)", () => {
    // 같은 줄의 굴 한 쌍: 사이에서 오른쪽으로 가면 계속 돈다
    const b = withTiles({ tunnels: [[cellOf(2, 5), cellOf(10, 5)]] })
    const p = slidePath(b, [cellOf(5, 5), 255, 254, 253], 0, 1)
    expect(p.looped).toBe(true)
    expect(p.end).toBeGreaterThanOrEqual(cellOf(2, 5))
    expect(p.end).toBeLessThanOrEqual(cellOf(10, 5))
    expect(slide(b, [cellOf(5, 5), 255, 254, 253], 0, 1)).toBe(p.end)
  })
})

function neighbors(c: number): number[] {
  const x = c % SIZE
  const y = Math.floor(c / SIZE)
  const out: number[] = []
  for (let d = 0; d < 4; d++) {
    const nx = x + DX[d]
    const ny = y + DY[d]
    if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) out.push(ny * SIZE + nx)
  }
  return out
}

function tileCells(t: Tiles): number[] {
  return [...t.snow, ...t.slopes.map((s) => s.cell), ...t.tunnels.flat()]
}

/** 금지 칸·이웃·고리 검사 */
function checkTiles(board: Board, positions: Positions, t: Tiles) {
  const cells = tileCells(t)
  expect(new Set(cells).size).toBe(cells.length)
  const targets = new Set(board.targets.map((x) => x.cell))
  for (const c of cells) {
    expect(c).toBeGreaterThanOrEqual(0)
    expect(c).toBeLessThan(CELLS)
    expect(targets.has(c)).toBe(false)
    expect(CENTER.includes(c)).toBe(false)
    expect(CENTER_RING.includes(c)).toBe(false)
    expect(positions.includes(c)).toBe(false)
    for (const n of neighbors(c)) expect(cells.includes(n)).toBe(false)
  }
  for (const s of t.slopes) {
    expect([0, 1, 2, 3]).toContain(s.color)
    expect(["/", "\\"]).toContain(s.kind)
  }
  if (t.slopes.length + t.tunnels.length === 0) return
  const tb: Board = { ...board, tiles: t }
  for (let color = 0; color < ANIMAL_COUNT; color++) {
    const pos: Positions = [-1, -2, -3, -4]
    for (let c = 0; c < CELLS; c++) {
      if (CENTER.includes(c)) continue
      pos[color] = c
      for (const d of [0, 1, 2, 3] as Dir[]) {
        if (slidePath(tb, pos, color, d).looped) {
          throw new Error(`looped: color ${color} cell ${c} dir ${d}`)
        }
      }
    }
  }
}

describe("generateTiles", () => {
  it("CENTER_RING 은 가운데 둘레 12칸", () => {
    expect([...CENTER_RING]).toEqual([102, 103, 104, 105, 118, 121, 134, 137, 150, 151, 152, 153])
    expect(TILE_MAX).toEqual({ snow: 4, slope: 3, tunnel: 2 })
    expect(NO_COUNTS).toEqual({ snow: 0, slope: 0, tunnel: 0 })
    expect(NO_TILES).toEqual({ snow: [], slopes: [], tunnels: [] })
  })

  it("불변식 (시드 500개, 여러 개수 조합)", () => {
    const fixed: TileCounts[] = [
      { snow: 0, slope: 0, tunnel: 0 },
      { snow: 4, slope: 0, tunnel: 0 },
      { snow: 0, slope: 3, tunnel: 0 },
      { snow: 0, slope: 0, tunnel: 2 },
      { snow: 1, slope: 1, tunnel: 1 },
      { snow: 4, slope: 3, tunnel: 2 },
    ]
    let maxRuns = 0
    let maxExact = 0
    for (let seed = 1; seed <= 500; seed++) {
      const rng = mulberry32(seed)
      const board = generateBoard(rng)
      const positions = randomPositions(rng)
      const k = seed % (fixed.length + 1)
      const counts: TileCounts =
        k < fixed.length
          ? fixed[k]
          : {
              snow: Math.floor(rng() * 5),
              slope: Math.floor(rng() * 4),
              tunnel: Math.floor(rng() * 3),
            }
      const t = generateTiles(board, positions, counts, rng)
      expect(t.snow).toHaveLength(counts.snow)
      expect(t.slopes.length).toBeLessThanOrEqual(counts.slope)
      expect(t.tunnels.length).toBeLessThanOrEqual(counts.tunnel)
      checkTiles(board, positions, t)
      if (counts.snow === 4 && counts.slope === 3 && counts.tunnel === 2) {
        maxRuns++
        if (t.slopes.length === 3 && t.tunnels.length === 2) maxExact++
      }
    }
    expect(maxRuns).toBeGreaterThan(50)
    expect(maxExact / maxRuns).toBeGreaterThanOrEqual(0.95)
  }, 120_000)

  it("TILE_MAX 보다 큰 counts 는 TILE_MAX 로 잘린다", () => {
    const rng = mulberry32(42)
    const board = generateBoard(rng)
    const positions = randomPositions(rng)
    const t = generateTiles(board, positions, { snow: 9, slope: 9, tunnel: 9 }, rng)
    expect(t.snow).toHaveLength(4)
    expect(t.slopes.length).toBeLessThanOrEqual(3)
    expect(t.tunnels.length).toBeLessThanOrEqual(2)
    const neg = generateTiles(board, positions, { snow: -1, slope: -2, tunnel: -3 }, rng)
    expect(neg).toEqual(NO_TILES)
  })
})

describe("planRound / 타일", () => {
  const board = generateBoard(mulberry32(7))
  const start: Positions = [0, 15, 240, 255]

  it("counts 없으면 tiles = NO_TILES", () => {
    const r = planRound(board, { positions: start, mode: "carry", used: [] }, mulberry32(1))
    expect(r.tiles).toEqual(NO_TILES)
    const z = planRound(board, { positions: start, mode: "carry", used: [], counts: NO_COUNTS }, mulberry32(1))
    expect(z.tiles).toEqual(NO_TILES)
  })

  it("타일을 반영해 이미 서 있거나 한 번에 닿는 목표를 고르지 않는다, 타일은 시작 칸을 피한다", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const used = [0, 3, 5, 9]
      const r = planRound(
        board,
        { positions: seed % 2 ? start : null, mode: "carry", used, counts: TILE_MAX },
        mulberry32(seed),
      )
      expect(used).not.toContain(r.target)
      expect(r.tiles.snow).toHaveLength(4)
      checkTiles(board, r.positions, r.tiles)
      const tb: Board = { ...board, tiles: r.tiles }
      expect(reachesWithin1(tb, r.positions, board.targets[r.target])).toBe(false)
    }
  })

  it("이어가기: 앞 라운드 끝에 동물이 서 있던 칸에는 타일을 놓지 않는다", () => {
    // 앞 라운드 타일 칸 위에 동물이 서 있는 상황
    const prev = planRound(board, { positions: start, mode: "carry", used: [], counts: TILE_MAX }, mulberry32(5))
    const onTiles = [prev.tiles.snow[0], prev.tiles.snow[1], prev.tiles.snow[2], prev.tiles.snow[3]]
    for (let seed = 1; seed <= 20; seed++) {
      const r = planRound(board, { positions: onTiles, mode: "carry", used: [], counts: TILE_MAX }, mulberry32(seed))
      for (const c of tileCells(r.tiles)) expect(r.positions).not.toContain(c)
    }
  })
})
