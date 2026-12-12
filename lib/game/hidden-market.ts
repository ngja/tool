// 숨은 규칙 거래소: 주가 규칙 엔진(규칙 계산, 규칙 생성, 단계별 규칙 글).
// 진행자 브라우저가 이 모듈로 규칙을 만들고 라운드마다 새 주가를 계산한다(서버는 저장·검사·가리기만).

export const STOCK_COUNT = 8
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
  /** 전체 종목 중 자기 주가가 가장 낮으면(같아도) +lowPct, 아니고 가장 높으면 −highPct, 그 사이면 그대로 */
  | { kind: "priceRank"; lowPct: number; highPct: number }
  /** 자기 주가가 target 보다 낮으면 +upPct, 같거나 높으면 −downPct (대상 가격을 따라간다) */
  | { kind: "chase"; target: number; upPct: number; downPct: number }
  /** 이번 라운드 자기 매도량이 0 이면 +pct, 한 주라도 팔리면 −won */
  | { kind: "noSell"; pct: number; won: number }
  /** 이번 라운드 자기 매수량 + 매도량이 min 이상이면 +upPct, 아니면 −downPct */
  | { kind: "volume"; min: number; upPct: number; downPct: number }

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
    case "priceRank": {
      const others = input.prices.filter((_, j) => j !== self)
      if (input.prices[self] <= Math.min(...others)) return { pct: rule.lowPct }
      if (input.prices[self] >= Math.max(...others)) return { pct: -rule.highPct }
      return {}
    }
    case "chase":
      return { pct: input.prices[self] < input.prices[rule.target] ? rule.upPct : -rule.downPct }
    case "noSell":
      return input.sell[self] === 0 ? { pct: rule.pct } : { won: -rule.won }
    case "volume":
      return { pct: input.buy[self] + input.sell[self] >= rule.min ? rule.upPct : -rule.downPct }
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

// ── 규칙 생성 ────────────────────────────────────────────────

/** 가상의 회사 이름. 방마다 STOCK_COUNT 개를 무작위로 고른다 */
export const COMPANY_NAMES = [
  "별빛제약",
  "파도해운",
  "구름통신",
  "단풍식품",
  "바위건설",
  "번개모터스",
  "솔잎에너지",
  "달빛게임즈",
  "은하항공",
  "모래유통",
  "물결은행",
  "불꽃화학",
  "노을전자",
  "햇살바이오",
  "여울로봇",
  "산들패션",
]

/** 그래프 모양 규칙의 모양과 라운드별 변동(%). 한 바퀴 돌았을 때 크게 오르거나 내리지 않게 맞춘다 */
export const PATTERN_SHAPES: { name: string; steps: number[] }[] = [
  { name: "지그재그", steps: [15, -12] },
  { name: "계단", steps: [10, 10, -18] },
  { name: "산", steps: [20, 10, -15, -15] },
  { name: "골짜기", steps: [-15, -10, 15, 15] },
  { name: "W", steps: [-15, 15, -15, 20] },
  { name: "M", steps: [15, -15, 15, -15] },
  { name: "번개", steps: [25, -10, -10] },
]

/**
 * 규칙 틀의 묶음: 비슷하게 움직이는 틀끼리. 한 방에 같은 묶음은 FAMILY_CAP 개까지만 넣는다
 * (지난 변동 · 이번 라운드 매매량 · 보유 총량 · 가격 수준 · 라운드 순서 · 시크릿)
 */
export const RULE_FAMILY: Record<RuleKind, "move" | "volume" | "holdings" | "price" | "time" | "secret"> = {
  breadth: "move",
  follow: "move",
  buyCompare: "volume",
  sellPressure: "volume",
  noSell: "volume",
  volume: "volume",
  holdChange: "holdings",
  holdRange: "holdings",
  priceBand: "price",
  priceRank: "price",
  chase: "price",
  pattern: "time",
  secret: "secret",
}
const FAMILY_CAP = 2
const ALL_KINDS = Object.keys(RULE_FAMILY) as RuleKind[]

/** 서로 다른 틀 n 개를 고른다: 같은 묶음은 FAMILY_CAP 개까지 */
function pickKinds(n: number, random: () => number): RuleKind[] {
  const count = new Map<string, number>()
  const out: RuleKind[] = []
  for (const kind of shuffle(ALL_KINDS, random)) {
    const f = RULE_FAMILY[kind]
    if ((count.get(f) ?? 0) >= FAMILY_CAP) continue
    count.set(f, (count.get(f) ?? 0) + 1)
    out.push(kind)
    if (out.length === n) break
  }
  return out
}

/** 자기 자신을 가리키지 않는 무작위 순열: 종목 i 의 규칙이 볼 다른 종목은 perm[i] (서로 겹치지 않는다) */
function derangement(n: number, random: () => number): number[] {
  for (;;) {
    const perm = shuffle(
      Array.from({ length: n }, (_, i) => i),
      random,
    )
    if (perm.every((t, i) => t !== i)) return perm
  }
}

function shuffle<T>(items: T[], random: () => number): T[] {
  const a = [...items]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const intIn = (random: () => number, min: number, max: number, step = 1) =>
  min + step * Math.floor(random() * (Math.floor((max - min) / step) + 1))

/** target: 이 규칙이 다른 종목을 볼 때 쓸 종목(자기 자신이 아니고 다른 규칙과 겹치지 않음) */
function makeRule(kind: RuleKind, self: number, players: number, random: () => number, target: number): Rule {
  const pct = () => intIn(random, 5, 25)
  const won = () => intIn(random, 500, 2000, 100)
  switch (kind) {
    case "breadth":
      return { kind, up: intIn(random, 3, 5), upPct: pct(), down: intIn(random, 3, 5), downPct: pct() }
    case "follow":
      return { kind, target, pct: pct(), inverse: random() < 0.3 }
    case "holdChange":
      return { kind, target: random() < 0.5 ? self : target, perShare: intIn(random, 100, 300, 10), follow: random() < 0.3 }
    case "pattern": {
      const shape = PATTERN_SHAPES[intIn(random, 0, PATTERN_SHAPES.length - 1)]
      return { kind, shape: shape.name, steps: [...shape.steps] }
    }
    case "secret":
      return { kind, target, pct: pct(), won: won() }
    case "buyCompare":
      return { kind, target, up: won(), down: won() }
    case "holdRange": {
      const n = Math.max(1, players)
      const min = Math.max(1, Math.round(n * (1 + random())))
      const max = min + Math.max(1, Math.round(n * (2 + 2 * random())))
      return { kind, min, max, won: won() }
    }
    case "sellPressure":
      return { kind, target, downPct: pct(), upPct: pct() }
    case "priceBand":
      return { kind, level: intIn(random, 12000, 20000, 1000), downPct: pct(), upPct: pct() }
    case "priceRank":
      return { kind, lowPct: pct(), highPct: pct() }
    case "chase":
      return { kind, target, upPct: pct(), downPct: pct() }
    case "noSell":
      return { kind, pct: pct(), won: won() }
    case "volume": {
      const n = Math.max(1, players)
      return { kind, min: Math.max(2, Math.round(n * (2 + 3 * random()))), upPct: pct(), downPct: pct() }
    }
  }
}

/** 거래가 하나도 없을 때 rounds 라운드가 지난 뒤의 가격(생성기 건전성 검사용) */
export function simulateNoTrade(rules: Rule[], rounds: number): number[] {
  const zeros = Array(STOCK_COUNT).fill(0)
  let prev = Array(STOCK_COUNT).fill(START_PRICE)
  let prices = prev
  for (let round = 1; round <= rounds; round++) {
    const next = nextPrices(rules, { round, prev, prices, buy: zeros, sell: zeros, hold: zeros, hiddenNext: Array(STOCK_COUNT).fill(false) })
    prev = prices
    prices = next
  }
  return prices
}

const broken = (rules: Rule[]) => {
  const prices = simulateNoTrade(rules, 12)
  return prices.filter((p) => p === MIN_PRICE).length > 4 || Math.max(...prices) > START_PRICE * 100
}

// ── 규칙 글 ──────────────────────────────────────────────────

/**
 * 규칙 글 조각. stage 가 있으면 빈칸이 될 수 있는 칸(열리는 단계 0..4), 없으면 고정 글자.
 * core 는 그 규칙의 핵심 칸(방향·대상·기준처럼 추리의 답): 마지막 공개(4단계)에 연다.
 * link 는 같은 규칙 안 다른 칸의 번호: 부호만 다른 짝이라 그 칸과 같은 단계에 연다.
 * word 는 틀마다 늘 같은 낱말(오른·매수량 등): 처음엔 가리고 첫 공개 때 연다(글자 수로 맞혀 보는 재미, 정보는 없음)
 */
export type Piece = { text: string; stage?: number; core?: boolean; link?: number; word?: boolean }
/** 화면용 조각. hidden(빈칸)·next(다음 단계에 열릴 빈칸)는 글자 없이 낱말별 글자 수(w)만 있다: 한 글자 = 네모 한 칸 */
export type Segment = { t: string; k?: "hidden" | "next"; w?: number[] }

const fixed = (text: string): Piece => ({ text })
const slot = (text: string): Piece => ({ text, stage: 0 })
const mirror = (text: string, of: number): Piece => ({ text, stage: 0, link: of })
const word = (text: string): Piece => ({ text, stage: 0, word: true })
const core = (text: string): Piece => ({ text, stage: 0, core: true })
const signedPct = (n: number) => `${n > 0 ? "+" : ""}${n}%`
const signedWon = (n: number) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toLocaleString("ko-KR")}원`

/** 규칙 원문 조각. 칸은 모두 stage 0 으로 만들고 assignStages 가 단계를 정한다 */
export function ruleSource(rule: Rule, self: number, companies: string[]): Piece[] {
  const name = (i: number) => companies[i]
  switch (rule.kind) {
    case "breadth":
      return [
        fixed("지난번에 "), word("오른"), fixed(" 종목이 "), slot(String(rule.up)), fixed("개 이상이면 "), core(signedPct(rule.upPct)),
        fixed(", "), word("내린"), fixed(" 종목이 "), slot(String(rule.down)), fixed("개 이상이면 "), core(signedPct(-rule.downPct)),
      ]
    case "follow": {
      const [a, b] = rule.inverse ? [-rule.pct, rule.pct] : [rule.pct, -rule.pct]
      return [slot(name(rule.target)), fixed("의 가격이 지난번에 "), word("올랐으면"), fixed(" "), core(signedPct(a)), fixed(", 그렇지 않으면 "), mirror(signedPct(b), 4)]
    }
    case "holdChange": {
      const sign = rule.follow ? 1 : -1
      return [
        slot(name(rule.target)), fixed("의 보유 총량이 "), word("늘어난"), fixed(" 만큼 1주당 "), core(signedWon(sign * rule.perShare)),
        fixed(", 줄어든 만큼 1주당 "), mirror(signedWon(-sign * rule.perShare), 4),
      ]
    }
    case "pattern":
      return [fixed("주가 그래프가 "), slot(rule.shape), fixed(" 모양을 반복해서 그린다 ("), core(rule.steps.map(signedPct).join(" → ")), fixed(")")]
    case "secret":
      return [core(name(rule.target)), fixed("에 "), word("시크릿이 걸려 있으면"), fixed(" "), slot(signedPct(rule.pct)), fixed(", 그렇지 않으면 "), slot(signedWon(-rule.won))]
    case "buyCompare":
      return [
        fixed(`${name(self)}의 `), word("매수량"), fixed("이 "), core(name(rule.target)), fixed("의 매수량보다 많으면 "), slot(signedWon(rule.up)),
        fixed(", 그렇지 않으면 "), slot(signedWon(-rule.down)),
      ]
    case "holdRange":
      return [
        fixed(`${name(self)}의 보유 총량이 `), core(String(rule.min)), fixed("주 이상 "), core(String(rule.max)), fixed("주 이하이면 "), slot(signedWon(rule.won)),
        fixed(", 그렇지 않으면 "), mirror(signedWon(-rule.won), 5),
      ]
    case "sellPressure":
      return [core(name(rule.target)), fixed("의 "), word("매도량이 매수량보다 많으면"), fixed(" "), slot(signedPct(-rule.downPct)), fixed(", 그렇지 않으면 "), slot(signedPct(rule.upPct))]
    case "priceBand":
      return [fixed("주가가 "), core(signedWon(rule.level).slice(1)), fixed(" 이상이면 "), slot(signedPct(-rule.downPct)), fixed(", 그렇지 않으면 "), slot(signedPct(rule.upPct))]
    case "priceRank":
      return [
        fixed(`${companies.length}종목 중 주가가 가장 `), word("낮으면"), fixed(" "), core(signedPct(rule.lowPct)),
        fixed(", 가장 "), word("높으면"), fixed(" "), slot(signedPct(-rule.highPct)),
      ]
    case "chase":
      return [fixed("주가가 "), core(name(rule.target)), fixed("보다 "), word("낮으면"), fixed(" "), slot(signedPct(rule.upPct)), fixed(", 그렇지 않으면 "), slot(signedPct(-rule.downPct))]
    case "noSell":
      return [
        fixed(`${name(self)} 주식을 `), word("아무도 팔지 않으면"), fixed(" "), core(signedPct(rule.pct)),
        fixed(", "), word("한 주라도 팔리면"), fixed(" "), slot(signedWon(-rule.won)),
      ]
    case "volume":
      return [
        fixed(`${name(self)}의 `), word("매수량과 매도량을 합친 거래량"), fixed("이 "), core(String(rule.min)), fixed("주 이상이면 "),
        slot(signedPct(rule.upPct)), fixed(", 그렇지 않으면 "), slot(signedPct(-rule.downPct)),
      ]
  }
}

export function fullRuleText(pieces: Piece[]): string {
  return pieces.map((p) => p.text).join("")
}

/** 덜 중요한 칸이 둘 이상인 규칙이 처음에 그중 하나를 보여 줄 확률 */
export const START_HINT_CHANCE = 0.1

/** 나머지 덜 중요한 칸을 섞어서 차례로 넣을 단계: 2·3단계에 1/8 씩, 3/4 는 마지막 공개까지 가린다 */
const MINOR_STAGES = [2, 3, 4, 4, 4, 4, 4, 4]

/**
 * 칸마다 열리는 단계를 정한다. 초반에는 거의 다 가리고 조금씩 연다.
 * - core(핵심) 칸은 마지막 공개(4단계)
 * - word 칸(틀마다 같은 낱말)은 낱말이 있는 규칙의 1/3(내림)씩 첫·두 번째 공개(1·2단계), 나머지는 세 번째 공개(3단계). 한 규칙 안에서는 함께 연다
 * - 덜 중요한 칸: 둘 이상인 규칙은 START_HINT_CHANCE 확률로 하나만 처음부터(0) 보인다. 첫 공개 때는 열지 않는다.
 *   낱말도 처음 힌트도 없는 규칙은 하나를 3단계에 열고(마지막까지 통째로 빈칸이지 않게), 나머지는 MINOR_STAGES 차례로
 * - 부호만 다른 짝(link)은 짝과 같은 단계
 */
export function assignStages(sources: Piece[][], random: () => number = Math.random): Piece[][] {
  const out = sources.map((pieces) => pieces.map((p) => ({ ...p })))
  const wordRules = shuffle(
    out.flatMap((pieces, rule) => (pieces.some((p) => p.word) ? [rule] : [])),
    random,
  )
  const third = Math.floor(wordRules.length / 3)
  const wordStage = new Map(wordRules.map((rule, i) => [rule, i < third ? 1 : i < 2 * third ? 2 : 3]))
  const rest: { rule: number; piece: number }[] = []
  out.forEach((pieces, rule) => {
    const minor: number[] = []
    pieces.forEach((p, i) => {
      if (p.stage === undefined || p.link !== undefined) return
      if (p.core) p.stage = 4
      else if (p.word) p.stage = wordStage.get(rule)
      else minor.push(i)
    })
    const order = shuffle(minor, random)
    let k = 0
    if (order.length >= 2 && random() < START_HINT_CHANCE) pieces[order[k++]].stage = 0
    else if (order.length > 0 && !pieces.some((p) => p.word)) pieces[order[k++]].stage = 3
    for (; k < order.length; k++) rest.push({ rule, piece: order[k] })
  })
  shuffle(rest, random).forEach((r, k) => {
    out[r.rule][r.piece].stage = MINOR_STAGES[k % MINOR_STAGES.length]
  })
  for (const pieces of out) for (const p of pieces) if (p.link !== undefined) p.stage = pieces[p.link].stage
  return out
}

/** [단계 0..4][종목] 화면용 규칙 글. 아직 안 열린 칸은 글자를 넣지 않는다(서버에 보내도 새지 않게) */
export function ruleTextsByStage(sources: Piece[][]): Segment[][][] {
  return [0, 1, 2, 3, 4].map((s) =>
    sources.map((pieces) =>
      pieces.map((p): Segment => {
        if (p.stage === undefined || p.stage <= s) return { t: p.text }
        return { t: "", k: p.stage === s + 1 ? "next" : "hidden", w: p.text.split(" ").map((x) => x.length) }
      }),
    ),
  )
}

export type Market = { companies: string[]; rules: Rule[]; ruleTexts: Segment[][][] }

/** 방 하나의 회사·규칙·단계별 규칙 글. 거래 없이 망가지는 조합은 다시 뽑는다(최대 50번) */
export function generateMarket(players: number, random: () => number = Math.random): Market {
  const companies = shuffle(COMPANY_NAMES, random).slice(0, STOCK_COUNT)
  let rules: Rule[] = []
  for (let attempt = 0; attempt < 50; attempt++) {
    const kinds = pickKinds(STOCK_COUNT, random)
    const targets = derangement(STOCK_COUNT, random)
    rules = kinds.map((kind, self) => makeRule(kind, self, players, random, targets[self]))
    if (!broken(rules)) break
  }
  const sources = assignStages(
    rules.map((rule, i) => ruleSource(rule, i, companies)),
    random,
  )
  return { companies, rules, ruleTexts: ruleTextsByStage(sources) }
}
