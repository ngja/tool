import { describe, expect, it } from "vitest"
import {
  countRectangles,
  findRectangles,
  generateMask,
  generateRectPuzzle,
  generateBoard,
  isMaskConnected,
  compositionStats,
  mulberry32,
  overlapRatio,
  patternValues,
  parseRectPuzzle,
  RECT_DIFFICULTIES,
  RECT_DIFFICULTY_ORDER,
  RECT_LAYOUTS,
  RECT_SHAPES,
  rectKey,
  sumCounts,
} from "./rect-count"

describe("findRectangles", () => {
  it("1x1 부터 판 전체까지 합이 맞는 직사각형을 모두 찾는다", () => {
    const grid = [
      [1, 2],
      [3, 4],
    ]
    expect(countRectangles(grid, 3)).toBe(2) // [1,2] 가로, 3 한 칸
    expect(countRectangles(grid, 10)).toBe(1) // 판 전체
    expect(countRectangles(grid, 4)).toBe(2) // 4 한 칸, [1,3] 세로
    expect(countRectangles(grid, 5)).toBe(0)
    expect(findRectangles(grid, 3)).toEqual([
      { top: 1, left: 0, bottom: 1, right: 0 },
      { top: 0, left: 0, bottom: 0, right: 1 },
    ])
  })

  it("직사각형 수는 모두 합쳐 (R(R+1)/2)·(C(C+1)/2) 개", () => {
    const grid = [
      [1, 1, 1],
      [1, 1, 1],
    ]
    const total = [...sumCounts(grid).values()].reduce((a, b) => a + b, 0)
    expect(total).toBe(3 * 6)
    expect(countRectangles(grid, 2)).toBe(3 + 4) // 가로 2칸 4개 + 세로 2칸 3개
  })
})

describe("빈칸(0)과 판 밖(null)", () => {
  it("빈칸은 0으로 쳐서 직사각형에 넣을 수 있다", () => {
    const grid = [
      [3, 0],
      [0, 3],
    ]
    // 3 한 칸 2개, 3 을 품은 2칸짜리 4개(가로 2, 세로 2), 판 전체(6)는 아님
    expect(countRectangles(grid, 3)).toBe(6)
    expect(countRectangles(grid, 6)).toBe(1)
    expect(countRectangles(grid, 0)).toBe(2) // 빈칸 한 칸씩
  })


  it("빈 곳(null)이 들어간 직사각형은 세지 않는다", () => {
    const grid = [
      [1, 2, null],
      [3, 4, 5],
    ]
    expect(countRectangles(grid, 5)).toBe(1) // 5 한 칸만. [2,null] 이나 [null,5] 세로는 안 된다
    expect(countRectangles(grid, 9)).toBe(1) // [4,5] 가로
    expect(findRectangles(grid, 10)).toEqual([{ top: 0, left: 0, bottom: 1, right: 1 }])
    const total = [...sumCounts(grid).values()].reduce((a, b) => a + b, 0)
    expect(total).toBe(18 - 6) // 꽉 찬 2×3 판 18개 중 빈 곳을 덮는 6개 제외
  })

  it("도넛 모양(가운데 구멍)", () => {
    const grid = [
      [1, 1, 1],
      [1, null, 1],
      [1, 1, 1],
    ]
    expect(countRectangles(grid, 3)).toBe(4) // 네 변
    expect(countRectangles(grid, 9)).toBe(0)
  })
})

describe("generateMask", () => {
  for (const d of RECT_DIFFICULTY_ORDER) {
    const c = RECT_DIFFICULTIES[d]
    it(`${c.label}: 모든 모양이 한 덩어리이고 칸 수가 범위 안, 빈 줄이 없다`, () => {
      for (const shape of RECT_SHAPES) {
        for (let seed = 1; seed <= 40; seed++) {
          const m = generateMask(d, mulberry32(seed), shape)
          const cells = m.flat().filter(Boolean).length
          expect(isMaskConnected(m)).toBe(true)
          if (shape === "rect") expect(cells).toBe(c.rows * c.cols)
          else {
            expect(cells).toBeGreaterThanOrEqual(c.minCells)
            expect(cells).toBeLessThanOrEqual(c.maxCells)
          }
          m.forEach((row) => expect(row.some(Boolean)).toBe(true))
          m[0].forEach((_, col) => expect(m.some((row) => row[col])).toBe(true))
        }
      }
    })
  }
})

describe("generateBoard", () => {
  for (const d of RECT_DIFFICULTY_ORDER) {
    const c = RECT_DIFFICULTIES[d]
    it(`${c.label}: 모양 판은 판 밖이 있고, 한 덩어리이며, 칸 수가 범위 안이고 8×8 안`, () => {
      for (const layout of RECT_LAYOUTS.filter((l) => l !== "box")) {
        for (let seed = 1; seed <= 40; seed++) {
          const b = generateBoard(d, mulberry32(seed), layout)
          const on = b.map((row) => row.map((k) => k !== "off"))
          const cells = on.flat().filter(Boolean).length
          expect(b.flat()).toContain("off")
          expect(isMaskConnected(on)).toBe(true)
          expect(cells).toBeGreaterThanOrEqual(c.minCells)
          expect(cells).toBeLessThanOrEqual(c.maxCells)
          expect(b.length).toBeLessThanOrEqual(8)
          expect(b[0].length).toBeLessThanOrEqual(8)
          on.forEach((row) => expect(row.some(Boolean)).toBe(true)) // 빈 줄은 잘라 낸다
        }
      }
    })
  }

  it("피라미드는 위에서 아래로 줄이 넓어지거나(돌린 방향에 따라) 좌우 대칭이다", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const b = generateBoard("normal", mulberry32(seed), "pyramid")
      const on = b.map((row) => row.map((k) => k !== "off"))
      const mirrorLR = on.every((row) => row.every((v, i) => v === row[row.length - 1 - i]))
      const mirrorTB = on.every((row, r) => row.every((v, i) => v === on[on.length - 1 - r][i]))
      expect(mirrorLR || mirrorTB).toBe(true)
    }
  })
})

describe("generateRectPuzzle", () => {
  it("모든 판 배치가 조건(정답 개수, 겹침)을 맞춘다", () => {
    for (const d of RECT_DIFFICULTY_ORDER) {
      const c = RECT_DIFFICULTIES[d]
      for (const layout of RECT_LAYOUTS) {
        for (let seed = 1; seed <= 15; seed++) {
          const p = generateRectPuzzle(d, mulberry32(seed), undefined, undefined, layout)
          const areas = findRectangles(p.grid, p.target)
          expect(areas.length).toBeGreaterThanOrEqual(c.answerMin)
          expect(areas.length).toBeLessThanOrEqual(c.answerMax)
          expect(overlapRatio(areas)).toBeGreaterThanOrEqual(c.minOverlap)
          if (layout !== "box") expect(p.grid.flat()).toContain(null)
        }
      }
    }
  })

  for (const d of RECT_DIFFICULTY_ORDER) {
    const c = RECT_DIFFICULTIES[d]
    it(`${c.label}: 숫자, 타깃, 정답 개수가 난이도 범위 안이고 모양이 여러 가지`, () => {
      const holey = new Set<boolean>()
      const shaped = new Set<boolean>()
      for (let seed = 1; seed <= 200; seed++) {
        const p = generateRectPuzzle(d, mulberry32(seed))
        holey.add(p.grid.flat().includes(0))
        shaped.add(p.grid.flat().includes(null))
        expect(p.grid.length).toBeLessThanOrEqual(8)
        p.grid.forEach((row) => {
          expect(row).toHaveLength(p.grid[0].length)
          expect(row.length).toBeLessThanOrEqual(8)
          row.forEach((v) => expect(v === null || (v >= 0 && v <= c.maxValue)).toBe(true))
        })
        expect(p.target).toBeGreaterThanOrEqual(c.targetMin)
        expect(p.target).toBeLessThanOrEqual(c.targetMax)
        const areas = findRectangles(p.grid, p.target)
        expect(areas.length).toBeGreaterThanOrEqual(c.answerMin)
        expect(areas.length).toBeLessThanOrEqual(c.answerMax)
        expect(overlapRatio(areas)).toBeGreaterThanOrEqual(c.minOverlap)
        // 같은 숫자 조합의 정답만 되풀이되지 않는다
        const { distinct, maxShare } = compositionStats(p.grid, areas)
        expect(distinct).toBeGreaterThanOrEqual(Math.max(c.minDistinct, c.minDistinctRatio * areas.length))
        expect(maxShare).toBeLessThanOrEqual(c.maxSameShare)
      }
      expect(holey).toEqual(new Set([true, false])) // 빈칸 없는 판도, 빈칸 있는 판도 나온다
      expect(shaped).toEqual(new Set([true, false])) // 직사각형 판도, 모양 판도 나온다
    })
  }

  it("난이도마다 쓰는 배치 규칙이 모두 조건(정답 개수, 겹침, 숫자 조합 다양성)을 대체로 맞춘다", () => {
    for (const d of RECT_DIFFICULTY_ORDER) {
      const c = RECT_DIFFICULTIES[d]
      for (const pattern of c.patterns) {
        let fails = 0
        for (let seed = 1; seed <= 30; seed++) {
          const p = generateRectPuzzle(d, mulberry32(seed), undefined, pattern)
          const areas = findRectangles(p.grid, p.target)
          const { distinct, maxShare } = compositionStats(p.grid, areas)
          // 개수·겹침은 언제나 맞는다
          expect(areas.length).toBeGreaterThanOrEqual(c.answerMin)
          expect(areas.length).toBeLessThanOrEqual(c.answerMax)
          expect(overlapRatio(areas)).toBeGreaterThanOrEqual(c.minOverlap)
          if (distinct < c.minDistinct || distinct < c.minDistinctRatio * areas.length || maxShare > c.maxSameShare) fails++
        }
        // 규칙을 하나로 고정했을 때만 드물게 다양성 조건을 못 맞출 수 있다(무작위로 고르면 다른 규칙으로 다시 만든다)
        expect(fails, `${d} ${pattern}`).toBeLessThanOrEqual(5)
      }
    }
  }, 20000)

  it("규칙 무늬: 줄무늬·바둑판·대각선·덩어리·대칭은 숫자 3가지 이하, steps·gradient 는 한 칸 옮길 때 1씩 바뀐다", () => {
    const rnd = mulberry32(11)
    for (const pattern of ["rows", "cols", "checker", "diagonal", "blocks", "mirror"] as const) {
      for (let i = 0; i < 20; i++) expect(new Set(patternValues(pattern, 6, 6, 6, rnd).flat()).size, pattern).toBeLessThanOrEqual(3)
    }
    const step = (a: number, b: number, max: number) => (b - a + max) % max
    for (let i = 0; i < 20; i++) {
      const g = patternValues("gradient", 5, 5, 5, rnd)
      // 대각선 방향으로는 같은 숫자, 아래로는 1씩 커진다(끝에서 1로 돌아감)
      for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) expect(step(g[r][c], g[r + 1][c], 5)).toBe(1)
      const s = patternValues("steps", 5, 5, 5, rnd)
      const byRow = s.every((row) => row.every((v) => v === row[0]))
      const line = byRow ? s.map((row) => row[0]) : s[0]
      const d = step(line[0], line[1], 5)
      expect([1, 4]).toContain(d) // +1 또는 -1
      for (let k = 1; k < 4; k++) expect(step(line[k], line[k + 1], 5)).toBe(d)
    }
  })

  it("바둑판 규칙은 이웃한 두 칸이 늘 다르고 대각선은 같다", () => {
    const g = patternValues("checker", 5, 6, 5, mulberry32(3))
    g.forEach((row, r) =>
      row.forEach((v, c) => {
        if (c + 1 < row.length) expect(row[c + 1]).not.toBe(v)
        if (r + 1 < g.length && c + 1 < row.length) expect(g[r + 1][c + 1]).toBe(v)
      }),
    )
  })

  it("숫자 조합 통계", () => {
    const grid = [
      [2, 2, 2],
      [1, 3, 0],
    ]
    const areas = [
      { top: 0, left: 0, bottom: 0, right: 1 }, // 2+2
      { top: 0, left: 1, bottom: 0, right: 2 }, // 2+2
      { top: 1, left: 1, bottom: 1, right: 2 }, // 3(+빈칸)
      { top: 0, left: 0, bottom: 1, right: 0 }, // 2+1
    ]
    expect(compositionStats(grid, areas)).toEqual({ distinct: 3, maxShare: 0.5 })
    expect(compositionStats(grid, [])).toEqual({ distinct: 0, maxShare: 0 })
  })

  it("겹침 비율", () => {
    const a = { top: 0, left: 0, bottom: 0, right: 1 }
    const b = { top: 0, left: 1, bottom: 1, right: 1 }
    const far = { top: 3, left: 3, bottom: 3, right: 3 }
    expect(overlapRatio([a, b])).toBe(1)
    expect(overlapRatio([a, b, far])).toBeCloseTo(2 / 3)
    expect(overlapRatio([])).toBe(0)
  })

  it("같은 시드면 같은 문제, 직전 문제는 다시 내지 않는다", () => {
    expect(rectKey(generateRectPuzzle("normal", mulberry32(5)))).toBe(rectKey(generateRectPuzzle("normal", mulberry32(5))))
    const key = rectKey(generateRectPuzzle("easy", mulberry32(9)))
    for (let seed = 1; seed <= 50; seed++) expect(rectKey(generateRectPuzzle("easy", mulberry32(seed), key))).not.toBe(key)
  })
})

describe("parseRectPuzzle", () => {
  it("직사각형 정수 판과 숫자 타깃만 받는다", () => {
    expect(parseRectPuzzle({ grid: [[1, 2], [3, 4]], target: 5 })).toEqual({ grid: [[1, 2], [3, 4]], target: 5 })
    expect(parseRectPuzzle({ grid: [[1, null], [3, 4]], target: 5 })).toEqual({ grid: [[1, null], [3, 4]], target: 5 })
    expect(parseRectPuzzle({ grid: [[null, null]], target: 5 })).toBeNull()
    expect(parseRectPuzzle({ grid: [[1, 2], [3]], target: 5 })).toBeNull()
    expect(parseRectPuzzle({ grid: [[1.5]], target: 5 })).toBeNull()
    expect(parseRectPuzzle({ grid: [[1]] })).toBeNull()
    expect(parseRectPuzzle(null)).toBeNull()
  })
})
