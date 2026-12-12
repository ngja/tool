// 기억 포커: 52장 중 16장을 20초 동안 외운 뒤, 뒤집힌 4×4 판에서 두 자리를 골라
// 공유 카드 3장과 합친 5장으로 홀덤 족보를 만든다. 가장 높은 족보가 이 판 승자(동점은 모두 승).
// 문양은 비교하지 않는다(플러시 판정에만 쓴다).

import { mulberry32 } from "./cube-count"

export { mulberry32 }

/** 카드 코드: 숫자(23456789TJQKA) + 문양(s h d c). 예 "As", "Th", "2c" */
export type Card = string

export const RANKS = "23456789TJQKA"
export const SUITS = "shdc"
export const DECK: Card[] = [...SUITS].flatMap((s) => [...RANKS].map((r) => r + s))

export const BOARD_SIZE = 16
export const SHARED_SIZE = 3
export const PICK_COUNT = 2
/** 16장을 보여 주는 시간 */
export const MEMORIZE_MS = 20000
/** 문제를 낸 뒤 16장이 나오기까지: 안내 2초 + 3·2·1 */
export const POKER_LEAD_MS = 5000

/** 2..14 (A = 14) */
export const rankOf = (card: Card) => RANKS.indexOf(card[0]) + 2
export const suitOf = (card: Card) => card[1] as "s" | "h" | "d" | "c"

const SUIT_SYMBOL = { s: "♠", h: "♥", d: "♦", c: "♣" } as const
const rankText = (rank: number) => (rank === 10 ? "10" : RANKS[rank - 2])

export function cardLabel(card: Card): { rank: string; suit: "♠" | "♥" | "♦" | "♣"; red: boolean } {
  const suit = suitOf(card)
  return { rank: rankText(rankOf(card)), suit: SUIT_SYMBOL[suit], red: suit === "h" || suit === "d" }
}

export type PokerRound = {
  /** 판의 16장(자리 0..15, 왼쪽 위부터 행 순서) */
  board: Card[]
  /** 공유 카드 3장(16장에 없는 카드) */
  shared: Card[]
}

export function generatePokerRound(rnd: () => number = Math.random): PokerRound {
  const deck = [...DECK]
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return { board: deck.slice(0, BOARD_SIZE), shared: deck.slice(BOARD_SIZE, BOARD_SIZE + SHARED_SIZE) }
}

// ── 족보 ────────────────────────────────────────────────────

/** 0 하이카드, 1 원페어, 2 투페어, 3 트리플, 4 스트레이트, 5 플러시, 6 풀하우스, 7 포카드, 8 스트레이트 플러시 */
export type HandCategory = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8

export type Hand = {
  category: HandCategory
  /** 같은 족보끼리 비교할 숫자(앞에서부터, 길이 5, 모자라면 0) */
  ranks: number[]
  /** category 와 ranks 를 한 수로(클수록 높다). 서버 _poker_hand_value 와 같은 식 */
  value: number
  label: string
}

/** 5장의 족보. 문양은 플러시 판정에만 쓴다 */
export function evaluateHand(cards: Card[]): Hand {
  const ranks = cards.map(rankOf).sort((a, b) => b - a)
  const counts = new Map<number, number>()
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1)
  // 많이 나온 숫자 먼저, 같으면 높은 숫자 먼저
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])
  const flush = new Set(cards.map(suitOf)).size === 1
  const distinct = [...counts.keys()].sort((a, b) => b - a)
  let straightHigh = 0
  if (distinct.length === 5) {
    if (distinct[0] - distinct[4] === 4) straightHigh = distinct[0]
    else if (distinct.join() === "14,5,4,3,2") straightHigh = 5 // A-2-3-4-5
  }

  let category: HandCategory
  let order: number[]
  if (straightHigh && flush) [category, order] = [8, [straightHigh]]
  else if (groups[0][1] === 4) [category, order] = [7, [groups[0][0], groups[1][0]]]
  else if (groups[0][1] === 3 && groups[1][1] === 2) [category, order] = [6, [groups[0][0], groups[1][0]]]
  else if (flush) [category, order] = [5, ranks]
  else if (straightHigh) [category, order] = [4, [straightHigh]]
  else if (groups[0][1] === 3) [category, order] = [3, groups.map((g) => g[0])]
  else if (groups[0][1] === 2 && groups[1][1] === 2) [category, order] = [2, groups.map((g) => g[0])]
  else if (groups[0][1] === 2) [category, order] = [1, groups.map((g) => g[0])]
  else [category, order] = [0, ranks]

  const padded = [...order, 0, 0, 0, 0, 0].slice(0, 5)
  const value = padded.reduce((acc, r) => acc * 16 + r, category)
  return { category, ranks: padded, value, label: handLabel(category, padded) }
}

function handLabel(category: HandCategory, ranks: number[]): string {
  const [a, b] = ranks.map(rankText)
  switch (category) {
    case 0:
      return `${a} 하이카드`
    case 1:
      return `${a} 원페어`
    case 2:
      return `${a}·${b} 투페어`
    case 3:
      return `${a} 트리플`
    case 4:
      return `${a} 스트레이트`
    case 5:
      return `${a} 플러시`
    case 6:
      return `${a}·${b} 풀하우스`
    case 7:
      return `${a} 포카드`
    case 8:
      return ranks[0] === 14 ? "로열 플러시" : `${a} 스트레이트 플러시`
  }
}

export const compareHands = (a: Hand, b: Hand) => a.value - b.value

/** 고른 두 자리 + 공유 3장의 족보. 서로 다른 두 자리(0..15)가 아니면 null */
export function handOf(round: PokerRound, picks: number[] | null | undefined): Hand | null {
  if (!picks || picks.length !== PICK_COUNT) return null
  const [p, q] = picks
  const valid = (x: number) => Number.isInteger(x) && x >= 0 && x < round.board.length
  if (!valid(p) || !valid(q) || p === q) return null
  return evaluateHand([round.board[p], round.board[q], ...round.shared])
}

/** 16장 중 가장 좋은 두 자리(같은 최고가 여럿이면 모두) */
export function bestPicks(round: PokerRound): { hand: Hand; picks: [number, number][] } {
  let best: Hand | null = null
  let picks: [number, number][] = []
  for (let p = 0; p < round.board.length; p++) {
    for (let q = p + 1; q < round.board.length; q++) {
      const hand = handOf(round, [p, q])!
      if (!best || hand.value > best.value) {
        best = hand
        picks = [[p, q]]
      } else if (hand.value === best.value) picks.push([p, q])
    }
  }
  return { hand: best!, picks }
}

/**
 * 이 판 승자. 가장 높은 족보인 사람 모두(두 자리를 다 안 고른 사람은 제외).
 * 한 명뿐이면 이길 상대가 없으니 16장으로 만들 수 있는 최고 족보와 같을 때만 승(연습 규칙).
 */
export function roundWinners(round: PokerRound, picks: Record<string, number[] | null>): string[] {
  const ids = Object.keys(picks)
  const values = new Map<string, number>()
  for (const id of ids) {
    const hand = handOf(round, picks[id])
    if (hand) values.set(id, hand.value)
  }
  if (values.size === 0) return []
  const target = ids.length === 1 ? bestPicks(round).hand.value : Math.max(...values.values())
  return ids.filter((id) => values.get(id) === target)
}

// ── 시간표(서버 마이그레이션 20261212000014 와 같은 값) ─────────

export function pokerTimeline() {
  return { leadMs: POKER_LEAD_MS, memorizeMs: MEMORIZE_MS, pickAtMs: POKER_LEAD_MS + MEMORIZE_MS }
}

export type PokerPhase = { kind: "intro" } | { kind: "count"; n: number } | { kind: "memorize"; secondsLeft: number } | { kind: "pick" }

/** 문제를 낸 지 ms 가 지났을 때 보여 줄 장면 */
export function pokerPhaseAt(ms: number): PokerPhase {
  const t = pokerTimeline()
  if (ms < t.leadMs - 3000) return { kind: "intro" }
  if (ms < t.leadMs) return { kind: "count", n: Math.ceil((t.leadMs - ms) / 1000) }
  if (ms < t.pickAtMs) return { kind: "memorize", secondsLeft: Math.ceil((t.pickAtMs - ms) / 1000) }
  return { kind: "pick" }
}
