import { describe, expect, test } from "vitest"
import {
  applyChange,
  assignStages,
  COMPANY_NAMES,
  fullRuleText,
  generateMarket,
  MIN_PRICE,
  nextPrice,
  nextPrices,
  PATTERN_SHAPES,
  RULE_FAMILY,
  type Piece,
  type Rule,
  type RoundInput,
  ruleSource,
  ruleTextsByStage,
  simulateNoTrade,
  stageAt,
  START_PRICE,
  STOCK_COUNT,
} from "./hidden-market"

/** 테스트용 시드 난수(mulberry32) */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** i 번째만 v 이고 나머지는 fill 인 종목 수 길이 배열 */
function at<T>(i: number, v: T, fill: T): T[]
function at(i: number, v: number): number[]
function at<T>(i: number, v: T, fill: T = 0 as T): T[] {
  return Array.from({ length: STOCK_COUNT }, (_, j) => (j === i ? v : fill))
}

/** 모든 종목 10000, 직전 변동 없음(prev = prices), 거래 0, 가려짐 없음 */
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
  test("가격 순위: 가장 낮으면 오르고(같아도) 가장 높으면 내린다, 그 사이는 그대로", () => {
    const rule: Rule = { kind: "priceRank", lowPct: 20, highPct: 10 }
    expect(nextPrice(rule, 0, input({ prices: at(0, 8000, 10000) }))).toBe(9600)
    expect(nextPrice(rule, 0, input({ prices: at(0, 12000, 10000) }))).toBe(10800)
    expect(nextPrice(rule, 0, input())).toBe(12000) // 모두 같으면 가장 낮은 쪽이 먼저
    expect(nextPrice(rule, 0, input({ prices: [11000, 12000, 9000, 10000, 10000, 10000, 10000, 10000] }))).toBe(11000)
  })
  test("따라잡기: 대상보다 낮으면 오르고, 같거나 높으면 내린다", () => {
    const rule: Rule = { kind: "chase", target: 3, upPct: 10, downPct: 5 }
    expect(nextPrice(rule, 0, input({ prices: at(3, 12000, 10000) }))).toBe(11000)
    expect(nextPrice(rule, 0, input())).toBe(9500)
  })
  test("매도 금지: 아무도 안 팔면 퍼센트로 오르고, 한 주라도 팔리면 원 단위로 내린다", () => {
    const rule: Rule = { kind: "noSell", pct: 10, won: 1200 }
    expect(nextPrice(rule, 0, input({ buy: at(0, 5) }))).toBe(11000)
    expect(nextPrice(rule, 0, input({ sell: at(0, 1) }))).toBe(8800)
  })
  test("거래량: 매수+매도가 기준 이상이면 오른다(사고팔기 반복도 센다)", () => {
    const rule: Rule = { kind: "volume", min: 30, upPct: 15, downPct: 10 }
    expect(nextPrice(rule, 0, input({ buy: at(0, 15), sell: at(0, 15) }))).toBe(11500)
    expect(nextPrice(rule, 0, input({ buy: at(0, 15), sell: at(0, 14) }))).toBe(9000)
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

const NAMES = ["가람상사", "나래통신", "다솜식품", "라온건설", "마루제약", "바다해운", "사랑전자", "아라로봇"]
const TARGETED = new Set(["follow", "secret", "buyCompare", "sellPressure", "chase"])
const pctOk = (n: number) => Number.isInteger(n) && n >= 5 && n <= 25
const wonOk = (n: number) => n >= 500 && n <= 2000 && n % 100 === 0

describe("generateMarket", () => {
  test("회사 8개, 서로 다른 틀 8개, 대상 종목과 숫자 범위", () => {
    expect(STOCK_COUNT).toBe(8) // 전광판에 4개씩 두 줄
    for (let seed = 1; seed <= 200; seed++) {
      const m = generateMarket(6, seeded(seed))
      expect(new Set(m.companies).size).toBe(STOCK_COUNT)
      for (const c of m.companies) expect(COMPANY_NAMES).toContain(c)
      expect(new Set(m.rules.map((r) => r.kind)).size).toBe(STOCK_COUNT)
      m.rules.forEach((rule, self) => {
        if ("target" in rule) {
          expect(rule.target).toBeGreaterThanOrEqual(0)
          expect(rule.target).toBeLessThan(STOCK_COUNT)
          if (TARGETED.has(rule.kind)) expect(rule.target).not.toBe(self)
        }
        switch (rule.kind) {
          case "breadth":
            expect(rule.up >= 3 && rule.up <= 5 && rule.down >= 3 && rule.down <= 5).toBe(true)
            expect(pctOk(rule.upPct) && pctOk(rule.downPct)).toBe(true)
            break
          case "follow":
            expect(pctOk(rule.pct)).toBe(true)
            break
          case "holdChange":
            expect(rule.perShare >= 100 && rule.perShare <= 300 && rule.perShare % 10 === 0).toBe(true)
            break
          case "pattern":
            expect(PATTERN_SHAPES.map((s) => s.name)).toContain(rule.shape)
            break
          case "secret":
            expect(pctOk(rule.pct) && wonOk(rule.won)).toBe(true)
            break
          case "buyCompare":
            expect(wonOk(rule.up) && wonOk(rule.down)).toBe(true)
            break
          case "holdRange":
            expect(wonOk(rule.won)).toBe(true)
            break
          case "sellPressure":
            expect(pctOk(rule.downPct) && pctOk(rule.upPct)).toBe(true)
            break
          case "priceBand":
            expect(rule.level >= 12000 && rule.level <= 20000 && rule.level % 1000 === 0).toBe(true)
            expect(pctOk(rule.downPct) && pctOk(rule.upPct)).toBe(true)
            break
          case "priceRank":
            expect(pctOk(rule.lowPct) && pctOk(rule.highPct)).toBe(true)
            break
          case "chase":
            expect(pctOk(rule.upPct) && pctOk(rule.downPct)).toBe(true)
            break
          case "noSell":
            expect(pctOk(rule.pct) && wonOk(rule.won)).toBe(true)
            break
          case "volume":
            expect(rule.min).toBeGreaterThanOrEqual(12) // 6명 × 2
            expect(rule.min).toBeLessThanOrEqual(30) // 6명 × 5
            expect(pctOk(rule.upPct) && pctOk(rule.downPct)).toBe(true)
            break
        }
      })
    }
  })

  test("비슷한 종류(같은 묶음)는 한 방에 2개까지, 다른 종목을 보는 규칙은 서로 다른 종목을 본다", () => {
    const seen = new Set<string>()
    for (let seed = 1; seed <= 300; seed++) {
      const m = generateMarket(6, seeded(seed))
      const families = new Map<string, number>()
      for (const r of m.rules) {
        seen.add(r.kind)
        families.set(RULE_FAMILY[r.kind], (families.get(RULE_FAMILY[r.kind]) ?? 0) + 1)
      }
      for (const n of families.values()) expect(n).toBeLessThanOrEqual(2)
      const targets = m.rules.flatMap((r, self) => ("target" in r && r.target !== self ? [r.target] : []))
      expect(new Set(targets).size).toBe(targets.length)
    }
    // 새 틀을 포함해 모든 틀이 나온다
    expect([...seen].sort()).toEqual(Object.keys(RULE_FAMILY).sort())
    expect(Object.keys(RULE_FAMILY)).toHaveLength(13)
  })

  test("보유 총량 범위 구간은 참가자 수에 비례", () => {
    for (const n of [5, 8]) {
      for (let seed = 1; seed <= 300; seed++) {
        const rule = generateMarket(n, seeded(seed)).rules.find((r) => r.kind === "holdRange")
        if (rule?.kind !== "holdRange") continue
        expect(rule.min).toBeGreaterThanOrEqual(n)
        expect(rule.max).toBeLessThanOrEqual(n * 6)
        expect(rule.max).toBeGreaterThan(rule.min)
      }
    }
  })

  test("거래가 없어도 망가지지 않는다", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const prices = simulateNoTrade(generateMarket(6, seeded(seed)).rules, 12)
      expect(prices.filter((p) => p === MIN_PRICE).length).toBeLessThanOrEqual(4)
      expect(Math.max(...prices)).toBeLessThanOrEqual(START_PRICE * 100)
    }
  })
})

describe("규칙 글", () => {
  test("원문이 자연스러운 문장", () => {
    expect(fullRuleText(ruleSource({ kind: "follow", target: 1, pct: 10, inverse: false }, 0, NAMES))).toBe(
      "나래통신의 가격이 지난번에 올랐으면 +10%, 그렇지 않으면 -10%",
    )
    expect(fullRuleText(ruleSource({ kind: "secret", target: 3, pct: 13, won: 1000 }, 0, NAMES))).toBe(
      "라온건설에 시크릿이 걸려 있으면 +13%, 그렇지 않으면 -1,000원",
    )
    expect(fullRuleText(ruleSource({ kind: "holdRange", min: 10, max: 30, won: 1500 }, 6, NAMES))).toBe(
      "사랑전자의 보유 총량이 10주 이상 30주 이하이면 +1,500원, 그렇지 않으면 -1,500원",
    )
    expect(fullRuleText(ruleSource({ kind: "holdChange", target: 2, perShare: 200, follow: false }, 0, NAMES))).toBe(
      "다솜식품의 보유 총량이 늘어난 만큼 1주당 -200원, 줄어든 만큼 1주당 +200원",
    )
    expect(fullRuleText(ruleSource({ kind: "priceRank", lowPct: 20, highPct: 15 }, 0, NAMES))).toBe("8종목 중 주가가 가장 낮으면 +20%, 가장 높으면 -15%")
    expect(fullRuleText(ruleSource({ kind: "chase", target: 4, upPct: 12, downPct: 9 }, 0, NAMES))).toBe("주가가 마루제약보다 낮으면 +12%, 그렇지 않으면 -9%")
    expect(fullRuleText(ruleSource({ kind: "noSell", pct: 10, won: 1200 }, 5, NAMES))).toBe(
      "바다해운 주식을 아무도 팔지 않으면 +10%, 한 주라도 팔리면 -1,200원",
    )
    expect(fullRuleText(ruleSource({ kind: "volume", min: 30, upPct: 15, downPct: 10 }, 1, NAMES))).toBe(
      "나래통신의 매수량과 매도량을 합친 거래량이 30주 이상이면 +15%, 그렇지 않으면 -10%",
    )
  })

  test("단계 글에 안 열린 칸 글자가 없다", () => {
    for (let seed = 1; seed <= 50; seed++) {
      const random = seeded(seed)
      const m = generateMarket(6, random)
      const sources = assignStages(
        m.rules.map((r, i) => ruleSource(r, i, m.companies)),
        seeded(seed + 1000),
      )
      const texts = ruleTextsByStage(sources)
      expect(texts).toHaveLength(5)
      for (let s = 0; s <= 4; s++) {
        sources.forEach((pieces, i) => {
          const segs = texts[s][i]
          expect(segs).toHaveLength(pieces.length)
          pieces.forEach((piece, k) => {
            if (piece.stage === undefined || piece.stage <= s) expect(segs[k]).toEqual({ t: piece.text })
            else expect(segs[k]).toEqual({ t: "", k: piece.stage === s + 1 ? "next" : "hidden", w: piece.text.split(" ").map((x) => x.length) })
          })
        })
      }
    }
  })

  test("generateMarket 의 단계 글도 같은 방식으로 가려져 있다", () => {
    const m = generateMarket(6, seeded(7))
    expect(m.ruleTexts).toHaveLength(5)
    for (const segs of m.ruleTexts[4]) for (const seg of segs) expect(seg.k).toBeUndefined()
    for (const segs of m.ruleTexts[0]) for (const seg of segs) if (seg.k) expect(seg.t).toBe("")
  })

  test("단계 분배", () => {
    const ROOMS = 200
    const openBy = [0, 0, 0, 0, 0]
    for (let seed = 1; seed <= ROOMS; seed++) {
      const m = generateMarket(6, seeded(seed))
      const sources = assignStages(m.rules.map((r, i) => ruleSource(r, i, m.companies)), seeded(seed + 500))
      const slots: Piece[] = sources.flat().filter((p) => p.stage !== undefined)
      // 처음부터 다 드러난 규칙은 없다
      for (const pieces of sources) expect(pieces.some((p) => (p.stage ?? 0) >= 1)).toBe(true)
      // 단계 1~4 마다 적어도 한 칸이 새로 열린다
      for (let s = 1; s <= 4; s++) expect(slots.some((p) => p.stage === s)).toBe(true)
      // 핵심 칸은 규칙마다 하나 이상이고 모두 마지막 공개(4단계)에 열린다
      for (const pieces of sources) expect(pieces.some((p) => p.core)).toBe(true)
      for (const p of slots.filter((x) => x.core)) expect(p.stage).toBe(4)
      // 틀마다 같은 낱말 칸: 처음엔 빈칸, 규칙의 1/3 씩 첫·두 번째 공개 때, 나머지는 세 번째 공개 때(한 규칙 안에서는 함께)
      const wordRules = sources.filter((pieces) => pieces.some((p) => p.word))
      for (const pieces of wordRules) {
        const stages = new Set(pieces.filter((p) => p.word).map((p) => p.stage))
        expect(stages.size).toBe(1)
        expect([1, 2, 3]).toContain([...stages][0])
      }
      const wordStage = (s: number) => wordRules.filter((pieces) => pieces.find((p) => p.word)!.stage === s).length
      expect(wordStage(1)).toBe(Math.floor(wordRules.length / 3))
      expect(wordStage(2)).toBe(Math.floor(wordRules.length / 3))
      sources.forEach((pieces) => {
        const minor = pieces.filter((p) => p.stage !== undefined && !p.word && !p.core && p.link === undefined)
        // 처음에 보이는 칸은 규칙마다 많아야 하나(부호만 다른 짝은 하나로 셈), 덜 중요한 칸 중에서만
        expect(minor.filter((p) => p.stage === 0).length).toBeLessThanOrEqual(1)
        // 첫 공개 때는 낱말만 열리고 숫자 칸은 열리지 않는다
        for (const p of minor) expect(p.stage).not.toBe(1)
        // 핵심이 아닌 칸이 있는 규칙은 세 번째 공개까지 그중 하나는 열린다(마지막까지 통째로 빈칸인 규칙은 없게)
        const nonCore = pieces.filter((p) => p.stage !== undefined && !p.core)
        if (nonCore.length > 0) expect(nonCore.some((p) => p.stage! <= 3)).toBe(true)
      })
      for (let s = 0; s <= 4; s++) openBy[s] += slots.filter((p) => p.stage! <= s).length / slots.length
    }
    // 단계별로 열린 칸의 평균 비율: 처음 ~1%, 첫 공개 ~8%, 두 번째 ~21%, 세 번째 ~45%
    const avg = openBy.map((n) => n / ROOMS)
    expect(avg[0]).toBeLessThanOrEqual(0.02)
    expect(avg[1]).toBeLessThanOrEqual(0.1)
    expect(avg[2]).toBeLessThanOrEqual(0.25)
    expect(avg[3]).toBeLessThanOrEqual(0.48)
    expect(avg[4]).toBe(1)
  })

  test("틀마다 핵심 칸은 마지막 공개 때 열린다", () => {
    // 핵심 칸과 그 부호만 다른 짝
    const late = (rule: Rule) => {
      const pieces = assignStages([ruleSource(rule, 0, NAMES)], seeded(9))[0]
      const key = (p: Piece) => p.core || (p.link !== undefined && pieces[p.link].core)
      return pieces.filter((p) => key(p) && p.stage === 4).map((p) => p.text)
    }
    expect(late({ kind: "secret", target: 3, pct: 13, won: 1000 })).toEqual(["라온건설"])
    expect(late({ kind: "priceBand", level: 15000, downPct: 12, upPct: 8 })).toEqual(["15,000원"])
    expect(late({ kind: "volume", min: 30, upPct: 15, downPct: 10 })).toEqual(["30"])
    expect(late({ kind: "follow", target: 1, pct: 10, inverse: true })).toEqual(["-10%", "+10%"])
    expect(late({ kind: "breadth", up: 3, upPct: 17, down: 4, downPct: 13 })).toEqual(["+17%", "-13%"])
    expect(late({ kind: "holdRange", min: 10, max: 30, won: 1500 })).toEqual(["10", "30"])
    expect(late({ kind: "chase", target: 4, upPct: 12, downPct: 9 })).toEqual(["마루제약"])
    expect(late({ kind: "pattern", shape: "산", steps: [20, -10, -10] })).toEqual(["+20% → -10% → -10%"])
  })

  test("처음에 가려진 칸 중 정보가 있는 칸이 규칙마다 하나 이상이다", () => {
    // 틀마다 늘 같은 낱말은 처음엔 가리고 세 번째 공개까지 열린다(그 낱말만 가려서는 안 됨), 서로 부호만 다른 두 값은 함께 열린다
    const CONSTANT = [
      "오른", "내린", "올랐으면", "늘어난", "시크릿이 걸려 있으면", "매수량", "매도량이 매수량보다 많으면",
      "낮으면", "높으면", "아무도 팔지 않으면", "한 주라도 팔리면", "매수량과 매도량을 합친 거래량",
    ]
    const MIRRORS: Partial<Record<Rule["kind"], [number, number]>> = { follow: [4, 6], holdChange: [4, 6], holdRange: [5, 7] }
    for (let seed = 1; seed <= 300; seed++) {
      const m = generateMarket(6, seeded(seed))
      m.rules.forEach((rule, i) => {
        const full = m.ruleTexts[4][i]
        for (let s = 0; s <= 4; s++) {
          const segs = m.ruleTexts[s][i]
          segs.forEach((seg, k) => {
            if (CONSTANT.includes(full[k].t) && (s === 0 || s >= 3)) expect(!!seg.k).toBe(s === 0)
          })
          const pair = MIRRORS[rule.kind]
          if (pair) expect(!!segs[pair[0]].k).toBe(!!segs[pair[1]].k)
        }
        const hidden = m.ruleTexts[0][i].flatMap((seg, k) => (seg.k ? [full[k].t] : []))
        expect(hidden.some((t) => !CONSTANT.includes(t))).toBe(true)
      })
    }
  })

  test("그래프 모양 규칙은 마지막 단계에 변동 수열을 보여 준다", () => {
    const rule: Rule = { kind: "pattern", shape: "산", steps: [20, -10, -10] }
    const pieces = ruleSource(rule, 0, NAMES)
    expect(fullRuleText(pieces)).toBe("주가 그래프가 산 모양을 반복해서 그린다 (+20% → -10% → -10%)")
    const staged = assignStages([pieces, ...NAMES.slice(1).map((_, i) => ruleSource({ kind: "priceBand", level: 15000, downPct: 10, upPct: 5 }, i + 1, NAMES))], seeded(3))
    const steps = staged[0].find((p) => p.text === "+20% → -10% → -10%")
    expect(steps?.stage).toBe(4)
  })
})
