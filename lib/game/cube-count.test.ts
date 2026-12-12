import { describe, expect, it } from "vitest"
import {
  allTopsVisible,
  countCubes,
  cropHeights,
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  generatePile,
  isConnected,
  isTopVisible,
  mulberry32,
  parseAnswer,
  pileKey,
  pileMaxHeight,
} from "./cube-count"

describe("generatePile", () => {
  for (const difficulty of DIFFICULTY_ORDER) {
    const config = DIFFICULTIES[difficulty]

    it(`${config.label}: 개수가 범위 안이고, 한 덩어리이며, 모든 칸 꼭대기가 보인다`, () => {
      for (let seed = 1; seed <= 150; seed++) {
        const pile = generatePile(difficulty, mulberry32(seed))
        expect(pile.total).toBe(countCubes(pile.heights))
        expect(pile.total).toBeGreaterThanOrEqual(config.min)
        expect(pile.total).toBeLessThanOrEqual(config.max)
        expect(pile.width).toBeLessThanOrEqual(config.size)
        expect(pile.depth).toBeLessThanOrEqual(config.size)
        expect(pile.heights).toHaveLength(pile.depth)
        pile.heights.forEach((row) => expect(row).toHaveLength(pile.width))
        expect(pileMaxHeight(pile)).toBeLessThanOrEqual(config.maxHeight)
        expect(isConnected(pile)).toBe(true)
        expect(allTopsVisible(pile)).toBe(true)
      }
    })

    it(`${config.label}: 빈 테두리 없이 잘려 있다`, () => {
      for (let seed = 1; seed <= 50; seed++) {
        const { heights, width, depth } = generatePile(difficulty, mulberry32(seed))
        expect(heights[0].some((h) => h > 0)).toBe(true)
        expect(heights[depth - 1].some((h) => h > 0)).toBe(true)
        expect(heights.some((r) => r[0] > 0)).toBe(true)
        expect(heights.some((r) => r[width - 1] > 0)).toBe(true)
      }
    })
  }

  it("최상: 좌우 대칭이고, 가운데에서 바깥으로 갈수록 높이가 같거나 낮아진다", () => {
    for (let seed = 1; seed <= 150; seed++) {
      const { heights, width, depth } = generatePile("expert", mulberry32(seed))
      expect(width % 2).toBe(1)
      heights.forEach((row) => expect(row).toEqual([...row].reverse()))
      const cx = (width - 1) / 2
      for (let z = 0; z < depth; z++) {
        for (let x = 0; x < width; x++) {
          if (x !== cx) {
            const inward = x < cx ? x + 1 : x - 1
            expect(heights[z][x]).toBeLessThanOrEqual(heights[z][inward])
          }
        }
      }
    }
  })

  it("최상: 상하좌우 대칭 모양도 섞여 나온다", () => {
    const fourWay = Array.from({ length: 60 }, (_, i) => generatePile("expert", mulberry32(i + 1))).filter(
      ({ heights }) => JSON.stringify(heights) === JSON.stringify([...heights].reverse()),
    )
    expect(fourWay.length).toBeGreaterThan(10)
    expect(fourWay.length).toBeLessThan(60)
  })

  it("같은 시드면 같은 모양, 시드가 다르면 대부분 다른 모양", () => {
    expect(pileKey(generatePile("normal", mulberry32(7)))).toBe(pileKey(generatePile("normal", mulberry32(7))))
    const keys = new Set(Array.from({ length: 50 }, (_, i) => pileKey(generatePile("normal", mulberry32(i + 1)))))
    expect(keys.size).toBeGreaterThan(45)
  })

  it("직전 모양(avoidKey)은 다시 내지 않는다", () => {
    const first = generatePile("easy", mulberry32(3))
    const key = pileKey(first)
    for (let seed = 1; seed <= 100; seed++) {
      expect(pileKey(generatePile("easy", mulberry32(seed), key))).not.toBe(key)
    }
  })
})

describe("isTopVisible", () => {
  it("높은 기둥에 둘러싸인 낮은 칸은 보이지 않는다", () => {
    const pile = cropHeights([
      [5, 5, 5],
      [5, 1, 5],
      [5, 5, 5],
    ])
    expect(isTopVisible(pile, 1, 1)).toBe(false)
    expect(isTopVisible(pile, 0, 0)).toBe(true)
    expect(allTopsVisible(pile)).toBe(false)
  })

  it("계단 모양은 모두 보인다", () => {
    const pile = cropHeights([
      [3, 2, 1],
      [2, 1, 1],
    ])
    expect(allTopsVisible(pile)).toBe(true)
  })
})

describe("cropHeights", () => {
  it("빈 테두리를 잘라내고 개수를 센다", () => {
    const pile = cropHeights([
      [0, 0, 0, 0],
      [0, 2, 1, 0],
      [0, 0, 3, 0],
    ])
    expect(pile).toEqual({ width: 2, depth: 2, heights: [[2, 1], [0, 3]], total: 6 })
  })
})

describe("isConnected", () => {
  it("대각선으로만 닿으면 떨어진 것으로 본다", () => {
    expect(isConnected(cropHeights([[1, 0], [0, 1]]))).toBe(false)
    expect(isConnected(cropHeights([[1, 1], [0, 1]]))).toBe(true)
  })
})

describe("parseAnswer", () => {
  it("숫자만 받는다", () => {
    expect(parseAnswer(" 23 ")).toBe(23)
    expect(parseAnswer("")).toBeNull()
    expect(parseAnswer("2a")).toBeNull()
    expect(parseAnswer("-3")).toBeNull()
    expect(parseAnswer(undefined)).toBeNull()
  })
})
