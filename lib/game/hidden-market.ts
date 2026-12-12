// 숨은 규칙 거래소: 주가 규칙 엔진(규칙 계산, 규칙 생성, 단계별 규칙 글).
// 진행자 브라우저가 이 모듈로 규칙을 만들고 라운드마다 새 주가를 계산한다(서버는 저장·검사·가리기만).

export const STOCK_COUNT = 7
export const START_PRICE = 10_000
export const START_CASH = 100_000
export const MIN_PRICE = 100
export const MAX_PRICE = 1_000_000_000
/** 참가자마다 거래 간격(ms). 서버도 같은 값으로 검사한다 */
export const TRADE_COOLDOWN_MS = 2000

export const ROUND_OPTIONS = [8, 12, 16] as const
export type RoundCount = (typeof ROUND_OPTIONS)[number]
export const ROUND_SECS_OPTIONS = [60, 90, 120, 180] as const

/** 규칙 글 단계가 열리는 라운드(그 라운드 시작 때). 마지막 = 모든 규칙 공개. 서버에도 같은 표가 있다 */
export const REVEAL_ROUNDS: Record<RoundCount, number[]> = {
  8: [2, 4, 6, 7],
  12: [3, 6, 9, 10],
  16: [4, 8, 12, 14],
}

/** 이 라운드에 열려 있는 단계(0..4) */
export function stageAt(round: number, revealRounds: number[]): number {
  return revealRounds.filter((r) => r <= round).length
}

/** 퍼센트(pct)는 정수 퍼센트(13 = +13%), 원(won)은 정수 */
export type Rule =
  /** 자기 제외 직전에 오른 종목이 up 개 이상이면 +upPct, 아니면 내린 종목이 down 개 이상이면 −downPct, 둘 다 아니면 그대로 */
  | { kind: "breadth"; up: number; upPct: number; down: number; downPct: number }
  /** target 이 직전에 올랐으면 +pct, 아니면 −pct (inverse 면 반대) */
  | { kind: "follow"; target: number; pct: number; inverse: boolean }
  /** target 의 보유 총량이 늘어난 만큼 주당 −perShare (follow 면 부호 반대) */
  | { kind: "holdChange"; target: number; perShare: number; follow: boolean }
  /** 라운드마다 steps 를 차례로 반복(퍼센트) */
  | { kind: "pattern"; shape: string; steps: number[] }
  /** 다음 라운드에 target 이 시크릿에 가려지면 +pct, 아니면 −won */
  | { kind: "secret"; target: number; pct: number; won: number }
  /** 자기 매수량이 target 의 매수량보다 많으면 +up, 아니면 −down */
  | { kind: "buyCompare"; target: number; up: number; down: number }
  /** 자기 보유 총량이 min 이상 max 이하이면 +won, 아니면 −won */
  | { kind: "holdRange"; min: number; max: number; won: number }
  /** target 의 매도량이 매수량보다 많으면 −downPct, 아니면 +upPct */
  | { kind: "sellPressure"; target: number; downPct: number; upPct: number }
  /** 자기 주가가 level 이상이면 −downPct, 아니면 +upPct */
  | { kind: "priceBand"; level: number; downPct: number; upPct: number }

export type RuleKind = Rule["kind"]

/**
 * 라운드 round 가 끝났을 때 새 주가 계산에 쓰는 값. 모두 라운드 round 까지 확정된 값이다.
 * prev = 직전 라운드 가격(1라운드는 prices 와 같게: "오르지 않음"), buy·sell = 이번 라운드 매수·매도량,
 * hold = 이번 라운드 끝 보유 총량, hiddenNext = 다음 라운드에 시크릿으로 가려지는지
 */
export type RoundInput = {
  round: number
  prev: number[]
  prices: number[]
  buy: number[]
  sell: number[]
  hold: number[]
  hiddenNext: boolean[]
}

/** 퍼센트는 10원 단위로 반올림, 그다음 최저가·상한으로 자른다 */
export function applyChange(price: number, change: { pct?: number; won?: number }): number {
  let next = price
  if (change.pct !== undefined) next = Math.round((price * (100 + change.pct)) / 1000) * 10
  else if (change.won !== undefined) next = price + change.won
  return Math.min(MAX_PRICE, Math.max(MIN_PRICE, next))
}

const rose = (input: RoundInput, j: number) => input.prices[j] > input.prev[j]
const fell = (input: RoundInput, j: number) => input.prices[j] < input.prev[j]

function changeFor(rule: Rule, self: number, input: RoundInput): { pct?: number; won?: number } {
  switch (rule.kind) {
    case "breadth": {
      let up = 0
      let down = 0
      for (let j = 0; j < input.prices.length; j++) {
        if (j === self) continue
        if (rose(input, j)) up++
        else if (fell(input, j)) down++
      }
      if (up >= rule.up) return { pct: rule.upPct }
      if (down >= rule.down) return { pct: -rule.downPct }
      return {}
    }
    case "follow": {
      const up = rose(input, rule.target) !== rule.inverse
      return { pct: up ? rule.pct : -rule.pct }
    }
    case "holdChange": {
      const delta = input.buy[rule.target] - input.sell[rule.target]
      return { won: (rule.follow ? 1 : -1) * rule.perShare * delta }
    }
    case "pattern":
      return { pct: rule.steps[(input.round - 1) % rule.steps.length] }
    case "secret":
      return input.hiddenNext[rule.target] ? { pct: rule.pct } : { won: -rule.won }
    case "buyCompare":
      return { won: input.buy[self] > input.buy[rule.target] ? rule.up : -rule.down }
    case "holdRange": {
      const h = input.hold[self]
      return { won: h >= rule.min && h <= rule.max ? rule.won : -rule.won }
    }
    case "sellPressure":
      return { pct: input.sell[rule.target] > input.buy[rule.target] ? -rule.downPct : rule.upPct }
    case "priceBand":
      return { pct: input.prices[self] >= rule.level ? -rule.downPct : rule.upPct }
  }
}

/** 종목 self 의 다음 라운드 가격 */
export function nextPrice(rule: Rule, self: number, input: RoundInput): number {
  return applyChange(input.prices[self], changeFor(rule, self, input))
}

/** 모든 종목의 다음 라운드 가격. 입력만 보고 동시에 계산하므로 순서가 없다 */
export function nextPrices(rules: Rule[], input: RoundInput): number[] {
  return rules.map((rule, i) => nextPrice(rule, i, input))
}
