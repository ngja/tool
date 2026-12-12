import { describe, expect, test } from "vitest"
import { nextPrices, type Rule } from "./hidden-market"
import { STOCK_COUNT } from "./hidden-market"
import { changeOf, cooldownLeft, MAX_TRADE_QTY, maxBuy, runSettlement, toRoundInput } from "./hidden-market-online"
import type { MarketSettleInput } from "./party/types"

const flat = (p: number) => Array(STOCK_COUNT).fill(p)
const INPUT: MarketSettleInput = {
  round: 2,
  prev: flat(10000),
  prices: [11000, 10000, 10000, 10000, 10000, 10000, 10000],
  buy: [3, 0, 0, 0, 0, 0, 0],
  sell: flat(0),
  hold: [3, 0, 0, 0, 0, 0, 0],
  hidden_next: [false, false, true, false, false, false, false],
}
const RULES: Rule[] = [
  { kind: "follow", target: 1, pct: 10, inverse: false },
  { kind: "follow", target: 0, pct: 10, inverse: false },
  { kind: "secret", target: 2, pct: 10, won: 1000 },
  { kind: "secret", target: 2, pct: 20, won: 1000 },
  { kind: "holdChange", target: 0, perShare: 100, follow: true },
  { kind: "pattern", shape: "계단", steps: [5, 10] },
  { kind: "priceBand", level: 10000, downPct: 10, upPct: 10 },
]

describe("toRoundInput", () => {
  test("hidden_next 를 엔진 입력으로 옮긴다", () => {
    expect(toRoundInput(INPUT)).toEqual({ round: 2, prev: INPUT.prev, prices: INPUT.prices, buy: INPUT.buy, sell: INPUT.sell, hold: INPUT.hold, hiddenNext: INPUT.hidden_next })
  })
})

describe("runSettlement", () => {
  test("마감 → 입력 → 계산한 가격으로 정산", async () => {
    const calls: string[] = []
    let settled: number[] = []
    const api = {
      closeMarketRound: async (code: string, round: number) => void calls.push(`close ${code} ${round}`),
      getMarketSettleInput: async (code: string, round: number) => {
        calls.push(`input ${code} ${round}`)
        return INPUT
      },
      settleMarketRound: async (code: string, round: number, prices: number[]) => {
        calls.push(`settle ${code} ${round}`)
        settled = prices
      },
    }
    const prices = await runSettlement(api, "ABCDEF", 2, RULES)
    expect(calls).toEqual(["close ABCDEF 2", "input ABCDEF 2", "settle ABCDEF 2"])
    expect(prices).toEqual(nextPrices(RULES, toRoundInput(INPUT)))
    expect(settled).toEqual(prices)
    expect(prices[0]).toBe(9900) // 종목 1 이 오르지 않았으므로 −10%
    expect(prices[1]).toBe(11000) // 종목 0 이 올랐으므로 +10%
    expect(prices[2]).toBe(11000) // 종목 2 가 다음 라운드에 가려지므로 +10%
  })

  test("입력을 못 받으면 정산하지 않고 오류를 넘긴다", async () => {
    const calls: string[] = []
    const api = {
      closeMarketRound: async () => void calls.push("close"),
      getMarketSettleInput: async (): Promise<MarketSettleInput> => {
        throw new Error("too_early")
      },
      settleMarketRound: async () => void calls.push("settle"),
    }
    await expect(runSettlement(api, "ABCDEF", 1, RULES)).rejects.toThrow("too_early")
    expect(calls).toEqual(["close"])
  })
})

describe("changeOf", () => {
  test("직전 라운드 대비", () => {
    expect(changeOf([{ round: 1, prices: flat(10000) }, { round: 2, prices: flat(11000) }], 0, 2)).toEqual({ pct: 10, since: 1 })
  })
  test("가려졌던 라운드는 건너뛰고 마지막으로 보인 가격과 비교", () => {
    const history = [
      { round: 1, prices: flat(10000) },
      { round: 2, prices: [null, 1, 1, 1, 1, 1, 1] },
      { round: 3, prices: [null, 1, 1, 1, 1, 1, 1] },
      { round: 4, prices: [12000, 1, 1, 1, 1, 1, 1] },
    ]
    expect(changeOf(history, 0, 4)).toEqual({ pct: 20, since: 3 })
  })
  test("1라운드거나 현재 가격이 가려졌으면 null", () => {
    expect(changeOf([{ round: 1, prices: flat(10000) }], 0, 1)).toBeNull()
    expect(changeOf([{ round: 1, prices: flat(10000) }, { round: 2, prices: [null, 1, 1, 1, 1, 1, 1] }], 0, 2)).toBeNull()
  })
  test("소수 첫째 자리까지", () => {
    expect(changeOf([{ round: 1, prices: flat(10000) }, { round: 2, prices: flat(10333) }], 0, 2)).toEqual({ pct: 3.3, since: 1 })
  })
})

describe("cooldownLeft / maxBuy", () => {
  test("거래 간격 남은 시간", () => {
    expect(cooldownLeft(null, 5000)).toBe(0)
    expect(cooldownLeft(1000, 1500)).toBe(1500)
    expect(cooldownLeft(1000, 3500)).toBe(0)
  })
  test("살 수 있는 최대 수량", () => {
    expect(maxBuy(100000, 10000)).toBe(10)
    expect(maxBuy(9999, 10000)).toBe(0)
    expect(maxBuy(100000, 0)).toBe(0)
  })
  test("한 번에 거래할 수 있는 수량은 서버 한도(1,000,000주)까지", () => {
    expect(MAX_TRADE_QTY).toBe(1_000_000)
    expect(maxBuy(1_000_000_000, 100)).toBe(MAX_TRADE_QTY)
  })
})
