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

export type ChartDot = { round: number; price: number | null; x: number; y: number | null }
export type PriceChart = { dots: ChartDot[]; runs: number[][]; high: number | null; low: number | null }

/**
 * 전광판 가격 그래프 좌표(0~100, 퍼센트). 가로는 전체 라운드 기준이라 1라운드가 왼쪽 끝, 최종가(rounds + 1)가 오른쪽 끝이고
 * 진행한 만큼만 쓴다. 세로는 위아래 22% 를 전고점·전저점 글자 자리로 남긴다.
 * runs 는 이어 그릴 점 번호 묶음(가려진 라운드에서 끊김), high·low 는 공개된 가격 중 가장 높은·낮은 점(같으면 먼저 나온 것)
 */
export function priceChart(points: { round: number; price: number | null }[], rounds: number): PriceChart {
  const known = points.flatMap((p) => (p.price === null ? [] : [p.price]))
  const min = known.length ? Math.min(...known) : 0
  const max = known.length ? Math.max(...known) : 0
  const dots = points.map(({ round, price }) => ({
    round,
    price,
    x: ((round - 1) / Math.max(1, rounds)) * 100,
    y: price === null ? null : max === min ? 50 : 22 + (1 - (price - min) / (max - min)) * 56,
  }))
  const runs: number[][] = []
  dots.forEach((d, i) => {
    if (d.y === null) return
    if (i > 0 && dots[i - 1].y !== null && runs.length) runs[runs.length - 1].push(i)
    else runs.push([i])
  })
  const extremes = known.length >= 2 && max > min
  return {
    dots,
    runs,
    high: extremes ? points.findIndex((p) => p.price === max) : null,
    low: extremes ? points.findIndex((p) => p.price === min) : null,
  }
}

/** 이전 라운드 대비 순위 변동. 비교할 이전 순위가 없으면 그대로(same)로 본다 */
export function rankMove(prev: number | null, rank: number): { dir: "up" | "down" | "same"; n: number } {
  if (prev === null || prev === rank) return { dir: "same", n: 0 }
  return prev > rank ? { dir: "up", n: prev - rank } : { dir: "down", n: rank - prev }
}

/**
 * 보유 종목 수익: 평가액(수량 × 현재가), 수익 금액(평가액 − 매입 금액), 수익률(%, 소수 첫째 자리), 평균 매입가(원 단위 반올림).
 * 보유가 없으면 null, 가격이 가려졌으면 평균 매입가만
 */
export function holdingReturn(
  holding: number,
  cost: number,
  price: number | null,
): { value: number | null; profit: number | null; pct: number | null; avg: number } | null {
  if (holding <= 0) return null
  const avg = Math.round(cost / holding)
  if (price === null) return { value: null, profit: null, pct: null, avg }
  const value = holding * price
  const profit = value - cost
  return { value, profit, pct: cost > 0 ? Math.round((profit / cost) * 1000) / 10 : 0, avg }
}
