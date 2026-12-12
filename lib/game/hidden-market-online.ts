// 숨은 규칙 거래소 온라인 방 도우미(화면에서 쓰는 순수 함수와 라운드 정산 진행)
import { nextPrices, TRADE_COOLDOWN_MS, type Rule, type RoundInput } from "./hidden-market"
import type { MarketBoard, MarketSettleInput } from "./party/types"

export const MARKET_BASE_PATH = "/game/hidden-market"

export function toRoundInput(input: MarketSettleInput): RoundInput {
  return { round: input.round, prev: input.prev, prices: input.prices, buy: input.buy, sell: input.sell, hold: input.hold, hiddenNext: input.hidden_next }
}

type SettleApi = {
  closeMarketRound: (code: string, round: number) => Promise<unknown>
  getMarketSettleInput: (code: string, round: number) => Promise<MarketSettleInput>
  settleMarketRound: (code: string, round: number, prices: number[]) => Promise<unknown>
}

/**
 * 진행자 화면의 라운드 정산: 거래를 막고(이미 마감됐으면 서버가 그대로 둔다) → 라운드 입력을 받아
 * → 규칙대로 새 가격을 계산해 → 정산한다. 같은 라운드를 다시 정산해도 서버가 무시한다
 */
export async function runSettlement(api: SettleApi, code: string, round: number, rules: Rule[]): Promise<number[]> {
  await api.closeMarketRound(code, round)
  const input = await api.getMarketSettleInput(code, round)
  const prices = nextPrices(rules, toRoundInput(input))
  await api.settleMarketRound(code, round, prices)
  return prices
}

/** 현재 가격과 마지막으로 보인 이전 가격의 변동률(소수 첫째 자리). since = 몇 라운드 전과 비교했는지 */
export function changeOf(history: MarketBoard["history"], stock: number, round: number): { pct: number; since: number } | null {
  const now = history.find((h) => h.round === round)?.prices[stock]
  if (now === null || now === undefined) return null
  const before = history
    .filter((h) => h.round < round && h.prices[stock] !== null)
    .sort((a, b) => b.round - a.round)[0]
  if (!before) return null
  const prev = before.prices[stock] as number
  return { pct: Math.round(((now - prev) / prev) * 1000) / 10, since: round - before.round }
}

/** 마지막 성공 거래 뒤 남은 대기 시간(ms) */
export function cooldownLeft(lastOkAt: number | null, now: number): number {
  if (lastOkAt === null) return 0
  return Math.max(0, TRADE_COOLDOWN_MS - (now - lastOkAt))
}

/** 현금으로 살 수 있는 최대 수량 */
/** 한 번 거래의 수량 한도(서버 stock_trade 와 같음) */
export const MAX_TRADE_QTY = 1_000_000

export function maxBuy(cash: number, price: number): number {
  return price > 0 ? Math.min(MAX_TRADE_QTY, Math.floor(cash / price)) : 0
}
