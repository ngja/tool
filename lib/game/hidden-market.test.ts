import { describe, expect, test } from "vitest"
import { applyChange, nextPrice, nextPrices, type Rule, type RoundInput, stageAt, STOCK_COUNT } from "./hidden-market"

/** i 번째만 v 이고 나머지는 fill 인 길이 7 배열 */
function at<T>(i: number, v: T, fill: T): T[]
function at(i: number, v: number): number[]
function at<T>(i: number, v: T, fill: T = 0 as T): T[] {
  return Array.from({ length: STOCK_COUNT }, (_, j) => (j === i ? v : fill))
}

/** 7종목 모두 10000, 직전 변동 없음(prev = prices), 거래 0, 가려짐 없음 */
function input(over: Partial<RoundInput> = {}): RoundInput {
  const prices = over.prices ?? Array(STOCK_COUNT).fill(10000)
  return {
    round: 1,
    prev: prices,
    prices,
    buy: Array(STOCK_COUNT).fill(0),
    sell: Array(STOCK_COUNT).fill(0),
    hold: Array(STOCK_COUNT).fill(0),
    hiddenNext: Array(STOCK_COUNT).fill(false),
    ...over,
  }
}

describe("applyChange", () => {
  test("퍼센트는 10원 단위로 반올림", () => {
    expect(applyChange(10000, { pct: 13 })).toBe(11300)
    expect(applyChange(10000, { pct: -10 })).toBe(9000)
    expect(applyChange(10010, { pct: 5 })).toBe(10510)
  })
  test("최저가와 상한", () => {
    expect(applyChange(155, { pct: -50 })).toBe(100)
    expect(applyChange(300, { won: -1000 })).toBe(100)
    expect(applyChange(999_999_000, { pct: 50 })).toBe(1_000_000_000)
  })
  test("변동이 없으면 그대로", () => {
    expect(applyChange(12340, {})).toBe(12340)
  })
})

describe("nextPrice", () => {
  const breadth: Rule = { kind: "breadth", up: 4, upPct: 20, down: 4, downPct: 10 }
  test("시장 분위기: 자기 제외 오른 종목·내린 종목 개수", () => {
    expect(nextPrice(breadth, 0, input({ prev: [10000, 9000, 9000, 9000, 9000, 10000, 10000] }))).toBe(12000)
    expect(nextPrice(breadth, 0, input({ prev: [10000, 11000, 11000, 11000, 11000, 10000, 10000] }))).toBe(9000)
    expect(nextPrice(breadth, 0, input())).toBe(10000)
    // 자기 자신이 오른 것은 세지 않는다
    expect(nextPrice(breadth, 0, input({ prev: [9000, 9000, 9000, 9000, 10000, 10000, 10000] }))).toBe(10000)
  })
  test("따라가기: 1라운드는 오르지 않은 것으로 본다", () => {
    expect(nextPrice({ kind: "follow", target: 1, pct: 10, inverse: false }, 0, input())).toBe(9000)
    expect(nextPrice({ kind: "follow", target: 1, pct: 10, inverse: true }, 0, input())).toBe(11000)
    expect(nextPrice({ kind: "follow", target: 1, pct: 10, inverse: false }, 0, input({ prev: at(1, 9000, 10000) }))).toBe(11000)
  })
  test("보유 총량 변화: 산 만큼 − 판 만큼 주당 단가", () => {
    expect(nextPrice({ kind: "holdChange", target: 2, perShare: 200, follow: false }, 0, input({ buy: at(2, 7), sell: at(2, 2) }))).toBe(9000)
    expect(nextPrice({ kind: "holdChange", target: 2, perShare: 200, follow: true }, 0, input({ buy: at(2, 7), sell: at(2, 2) }))).toBe(11000)
  })
  test("그래프 모양: 라운드마다 수열을 반복", () => {
    const rule: Rule = { kind: "pattern", shape: "산", steps: [20, -10, -10] }
    expect(nextPrice(rule, 0, input({ round: 1 }))).toBe(12000)
    expect(nextPrice(rule, 0, input({ round: 2 }))).toBe(9000)
    expect(nextPrice(rule, 0, input({ round: 4 }))).toBe(12000)
  })
  test("시크릿: 다음 라운드에 대상이 가려지면 오른다", () => {
    const rule: Rule = { kind: "secret", target: 3, pct: 13, won: 1000 }
    expect(nextPrice(rule, 0, input({ hiddenNext: at(3, true, false) }))).toBe(11300)
    expect(nextPrice(rule, 0, input())).toBe(9000)
  })
  test("매수량 비교: 같으면 하락", () => {
    const rule: Rule = { kind: "buyCompare", target: 1, up: 1400, down: 700 }
    expect(nextPrice(rule, 0, input({ buy: [3, 3, 0, 0, 0, 0, 0] }))).toBe(9300)
    expect(nextPrice(rule, 0, input({ buy: [4, 3, 0, 0, 0, 0, 0] }))).toBe(11400)
  })
  test("보유 총량 범위: 경계 포함", () => {
    const rule: Rule = { kind: "holdRange", min: 10, max: 30, won: 1500 }
    expect(nextPrice(rule, 0, input({ hold: at(0, 30) }))).toBe(11500)
    expect(nextPrice(rule, 0, input({ hold: at(0, 10) }))).toBe(11500)
    expect(nextPrice(rule, 0, input({ hold: at(0, 31) }))).toBe(8500)
    expect(nextPrice(rule, 0, input({ hold: at(0, 9) }))).toBe(8500)
  })
  test("매도 압력: 같으면 상승", () => {
    const rule: Rule = { kind: "sellPressure", target: 1, downPct: 15, upPct: 5 }
    expect(nextPrice(rule, 0, input({ buy: at(1, 4), sell: at(1, 4) }))).toBe(10500)
    expect(nextPrice(rule, 0, input({ buy: at(1, 4), sell: at(1, 5) }))).toBe(8500)
  })
  test("가격대: 기준 이상이면 하락", () => {
    const rule: Rule = { kind: "priceBand", level: 10000, downPct: 12, upPct: 8 }
    expect(nextPrice(rule, 0, input())).toBe(8800)
    expect(nextPrice(rule, 0, input({ prices: at(0, 9990, 10000) }))).toBe(10790)
  })
})

describe("nextPrices", () => {
  test("모든 종목을 입력만 보고 동시에 계산한다", () => {
    const rules: Rule[] = [
      { kind: "follow", target: 1, pct: 10, inverse: false },
      { kind: "pattern", shape: "계단", steps: [20] },
      { kind: "priceBand", level: 50000, downPct: 10, upPct: 0 },
      { kind: "priceBand", level: 50000, downPct: 10, upPct: 0 },
      { kind: "priceBand", level: 50000, downPct: 10, upPct: 0 },
      { kind: "priceBand", level: 50000, downPct: 10, upPct: 0 },
      { kind: "priceBand", level: 50000, downPct: 10, upPct: 0 },
    ]
    // 종목 1은 이번에 오르지만, 입력에서는 오르지 않았으므로 종목 0은 내린다
    expect(nextPrices(rules, input())).toEqual([9000, 12000, 10000, 10000, 10000, 10000, 10000])
  })
})

describe("stageAt", () => {
  test("열린 단계 수", () => {
    const rounds = [3, 6, 9, 10]
    expect(stageAt(1, rounds)).toBe(0)
    expect(stageAt(2, rounds)).toBe(0)
    expect(stageAt(3, rounds)).toBe(1)
    expect(stageAt(9, rounds)).toBe(3)
    expect(stageAt(10, rounds)).toBe(4)
    expect(stageAt(12, rounds)).toBe(4)
  })
})
