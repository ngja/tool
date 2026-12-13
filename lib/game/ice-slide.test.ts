import { describe, expect, it } from "vitest"
import {
  ANIMAL_COUNT,
  CELLS,
  CENTER,
  SIZE,
  WALL,
  applyMove,
  applyMoves,
  generateBoard,
  isSolved,
  planRound,
  randomPositions,
  reachesWithin1,
  slide,
  type Board,
  type Dir,
  type Positions,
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
