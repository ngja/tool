// 만국기: 국기 여러 개가 1초 간격으로 지나가는 것을 쉬지 않고 3번 본 뒤, 잠시 기다렸다가
// 더 많은 국기 사이에서 앞서 나온 국기를 골라낸다. 판에는 앞서 나온 국기 중 고를 수 있는 개수만큼만 섞여 있고,
// 맞힌 국기 1개당 1점.
// 정규 3라운드 합계가 가장 낮은 1명이 탈락하고, 동점이면 그 사람들끼리 연장전을 한다.

import { FLAGS } from "./flags"
import { mulberry32 } from "./cube-count"

export { mulberry32 }

export type FlagDifficulty = "easy" | "normal" | "hard"

export type FlagConfig = {
  label: string
  /** 외울 국기 수 */
  show: number
  /** 고르는 판 크기(칸 수 = rows × cols) */
  rows: number
  cols: number
  /** 고를 수 있는 최대 개수 = 판에 섞인 앞서 나온 국기 수 */
  picks: number
  /** 국기 하나를 보여 주는 시간 */
  intervalMs: number
  /** 같은 순서로 몇 번 보여 주는지 */
  repeats: number
  /** 다 보여 준 뒤 고르기 전까지 기다리는 시간 */
  waitSec: number
  /** 헷갈리는 국기 넣기: 외울 국기와 닮은 함정 국기를 판에 몇 개 넣는지 */
  confusers: number
}

export const FLAG_DIFFICULTIES: Record<FlagDifficulty, FlagConfig> = {
  easy: { label: "하", show: 5, rows: 4, cols: 4, picks: 3, intervalMs: 1000, repeats: 3, waitSec: 3, confusers: 2 },
  // 방송 규칙: 10개를 1초 간격으로 3번, 25개 중에서 5개까지
  normal: { label: "중", show: 10, rows: 5, cols: 5, picks: 5, intervalMs: 1000, repeats: 3, waitSec: 3, confusers: 3 },
  hard: { label: "상", show: 12, rows: 6, cols: 6, picks: 6, intervalMs: 1000, repeats: 3, waitSec: 3, confusers: 4 },
}

export const FLAG_DIFFICULTY_ORDER: FlagDifficulty[] = ["easy", "normal", "hard"]

/** 정규 라운드 수 */
export const REGULAR_ROUNDS = 3

/**
 * 닮은 국기 묶음(색 순서가 뒤집혔거나, 같은 색 배치에 문장·별 하나 차이).
 * 기본으로는 한 라운드(외울 국기 + 고르는 판)에 한 묶음에서 하나만 나온다.
 * "헷갈리는 국기 넣기"를 켜면 일부 외울 국기에 대해 같은 묶음의 다른 국기를 함정으로 판에 넣는다.
 */
export const LOOKALIKE_GROUPS: string[][] = [
  ["id", "mc", "pl", "sg"], // 빨강·흰색 가로 두 줄
  ["td", "ro", "ad", "md"], // 파랑·노랑·빨강 세로 세 줄
  ["nl", "lu", "py"], // 빨강·흰색·파랑 가로
  ["ie", "ci", "it", "mx", "ng"], // 초록·흰색·주황/빨강 세로
  ["co", "ec", "ve"], // 노랑·파랑·빨강 가로
  ["ml", "gn", "sn", "cm"], // 초록·노랑·빨강 세로
  ["bo", "gh", "lt"], // 빨강·노랑·초록 가로
  ["au", "nz", "fj", "tv"], // 영국기가 들어간 파란 바탕
  ["ru", "si", "sk", "rs", "hr"], // 흰색·파랑·빨강 가로(+문장)
  ["qa", "bh"], // 톱니 무늬 흰색·적갈색/빨강
  ["jo", "ps", "sd", "kw", "ae"], // 빨강·초록·흰색·검정(범아랍 색)
  ["ye", "eg", "sy", "iq"], // 빨강·흰색·검정 가로
  ["hu", "tj", "ir", "bg"], // 빨강/흰색/초록 가로 세 줄
  ["at", "lv", "pe", "ca"], // 빨강·흰색·빨강
  ["no", "is", "dk", "fi", "se"], // 북유럽 십자
  ["ne", "in"], // 주황·흰색·초록 가로에 가운데 원
  ["ht", "li"], // 파랑·빨강 가로에 문장
  ["be", "de"], // 검정·노랑(금색)·빨강
  ["cz", "ph"], // 흰색·빨강 가로에 왼쪽 파란 삼각형
  ["cn", "vn"], // 빨간 바탕에 노란 별
  ["us", "lr", "my"], // 빨강·흰색 줄무늬에 왼쪽 위 파란 칸
  ["gr", "uy"], // 파랑·흰색 줄무늬에 왼쪽 위 칸
  ["jp", "bd", "pw"], // 바탕에 가운데 원 하나
  ["ar", "sv", "ni", "hn"], // 하늘색·흰색·하늘색 가로
  ["tr", "tn"], // 빨간 바탕에 흰 초승달과 별
  ["sl", "ga"], // 초록·흰색(노랑)·파랑 가로 세 줄
]

/** 사실상 똑같아서 "헷갈리는 국기 넣기"를 켜도 같은 라운드에 두지 않는 쌍(닮은 국기 묶음 안에 있다) */
export const IDENTICAL_PAIRS: [string, string][] = [
  ["id", "mc"], // 비율만 다르다
  ["td", "ro"], // 파랑 색조만 살짝 다르다
]

const GROUP_OF = new Map<string, number>()
LOOKALIKE_GROUPS.forEach((g, i) => g.forEach((code) => GROUP_OF.set(code, i)))
const IDENTICAL = new Set(IDENTICAL_PAIRS.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`]))

/** 닮은 국기 묶음이 같은 두 국기인지 */
export const isLookalike = (a: string, b: string) => a !== b && GROUP_OF.has(a) && GROUP_OF.get(a) === GROUP_OF.get(b)

export type FlagRound = {
  /** 외울 국기(보여 주는 순서대로) */
  shown: string[]
  /** 고르는 판(rows × cols, 왼쪽 위부터). 외울 국기 중 picks 개와 함정 국기 */
  grid: string[]
}

function shuffle<T>(list: T[], rnd: () => number): T[] {
  const out = [...list]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

export type FlagRoundOptions = {
  /** 헷갈리는 국기 넣기: 외울 국기 중 confusers 개에 대해 닮은 국기를 함정으로 판에 넣는다 */
  confusing?: boolean
}

/**
 * 한 라운드를 만든다. used 에 든 국기(앞 라운드에 나온 국기)는 되도록 다시 쓰지 않는다.
 * 닮은 국기 묶음에서는 하나만 쓴다(판에 없는 외울 국기와 닮은 함정도 나오지 않는다).
 * confusing 이면 묶음 confusers 개에서 외울 국기 하나와 닮은 함정 하나씩을 고른다(사실상 똑같은 쌍은 빼고).
 * 판에는 외울 국기 중 무작위 picks 개와 함정 국기를 섞는다.
 */
export function generateFlagRound(
  difficulty: FlagDifficulty,
  rnd: () => number = Math.random,
  used: Iterable<string> = [],
  options: FlagRoundOptions = {},
): FlagRound {
  const c = FLAG_DIFFICULTIES[difficulty]
  const decoyCount = c.rows * c.cols - c.picks
  const usedSet = new Set(used)
  // 새 국기를 먼저, 남은 국기가 모자라면 이미 나온 국기도
  const freshFirst = (codes: string[]) => [...shuffle(codes.filter((x) => !usedSet.has(x)), rnd), ...shuffle(codes.filter((x) => usedSet.has(x)), rnd)]

  const takenGroups = new Set<number>()
  const taken = new Set<string>()
  const shown: string[] = []
  const decoys: string[] = []

  if (options.confusing) {
    // 새 국기가 둘 이상 남은 묶음부터
    const freshCount = (i: number) => Math.min(2, LOOKALIKE_GROUPS[i].filter((x) => !usedSet.has(x)).length)
    const groups = shuffle(
      LOOKALIKE_GROUPS.map((_, i) => i),
      rnd,
    ).sort((x, y) => freshCount(y) - freshCount(x))
    for (const i of groups) {
      if (shown.length === Math.min(c.confusers, c.show, decoyCount)) break
      const [anchor, ...rest] = freshFirst(LOOKALIKE_GROUPS[i])
      const partner = rest.find((x) => !IDENTICAL.has(`${anchor}:${x}`))
      if (!partner) continue
      shown.push(anchor)
      decoys.push(partner)
      taken.add(anchor).add(partner)
      takenGroups.add(i)
    }
  }

  for (const code of freshFirst(FLAGS.map((f) => f.code))) {
    if (shown.length === c.show && decoys.length === decoyCount) break
    if (taken.has(code)) continue
    const g = GROUP_OF.get(code)
    if (g !== undefined) {
      if (takenGroups.has(g)) continue
      takenGroups.add(g)
    }
    if (shown.length < c.show) shown.push(code)
    else decoys.push(code)
    taken.add(code)
  }

  const inGrid = shuffle(shown, rnd).slice(0, c.picks)
  return { shown: shuffle(shown, rnd), grid: shuffle([...inGrid, ...decoys], rnd) }
}

/** 고른 국기 중 외울 국기였던 것의 수(최대 picks 개까지만 센다) */
export function scorePicks(round: FlagRound, picks: string[], maxPicks: number): number {
  const shown = new Set(round.shown)
  return [...new Set(picks)].slice(0, maxPicks).filter((code) => shown.has(code)).length
}

// ── 경기 진행(정규 3라운드 → 탈락자, 동점이면 연장전) ─────────────

export type PlayedRound = {
  /** 이 라운드에 참가한 사람 */
  participants: string[]
  /** 사람마다 이 라운드 점수 */
  scores: Record<string, number>
  overtime: boolean
}

export type NextStage =
  | { kind: "round"; participants: string[]; overtime: boolean; /** 정규 라운드 번호 또는 연장전 번호(1부터) */ number: number }
  | { kind: "done"; /** 탈락자. 혼자 하거나 한 명뿐이면 null */ eliminated: string | null }

/** 정규 라운드 점수 합계 */
export function regularTotals(players: string[], history: PlayedRound[]): Record<string, number> {
  const totals: Record<string, number> = Object.fromEntries(players.map((p) => [p, 0]))
  for (const round of history) {
    if (round.overtime) continue
    for (const p of players) totals[p] += round.scores[p] ?? 0
  }
  return totals
}

const lowest = (ids: string[], score: (id: string) => number) => {
  const min = Math.min(...ids.map(score))
  return ids.filter((id) => score(id) === min)
}

/**
 * 지금까지 치른 라운드로 다음에 할 일을 정한다.
 * 정규 3라운드를 모두 치르면 합계 꼴찌가 탈락하고, 꼴찌가 여럿이면 그 사람들만 연장전을 한다.
 * 연장전은 그 라운드 점수만 보고, 거기서도 꼴찌가 여럿이면 다시 연장전.
 */
export function nextStage(players: string[], history: PlayedRound[]): NextStage {
  const regular = history.filter((r) => !r.overtime).length
  if (regular < REGULAR_ROUNDS) return { kind: "round", participants: players, overtime: false, number: regular + 1 }
  if (players.length < 2) return { kind: "done", eliminated: null }

  const totals = regularTotals(players, history)
  let tied = lowest(players, (p) => totals[p])
  let overtimes = 0
  for (const round of history) {
    if (!round.overtime || tied.length === 1) continue
    overtimes++
    tied = lowest(tied, (p) => round.scores[p] ?? 0)
  }
  if (tied.length === 1) return { kind: "done", eliminated: tied[0] }
  return { kind: "round", participants: tied, overtime: true, number: overtimes + 1 }
}

/** 고르는 순서: 라운드마다 첫 순서를 한 사람씩 돌린다 */
export function pickOrder(participants: string[], roundIndex: number): string[] {
  if (participants.length === 0) return []
  const k = roundIndex % participants.length
  return [...participants.slice(k), ...participants.slice(0, k)]
}

export const flagName = (() => {
  const names = new Map(FLAGS.map((f) => [f.code, f.name]))
  return (code: string) => names.get(code) ?? code.toUpperCase()
})()

export const flagSrc = (code: string) => `/flags/${code}.svg`

// ── 라운드 시간표(서버 마이그레이션 20261212000013 의 _flag_config 와 같은 값) ─────────

/** 문제를 낸 뒤 첫 국기까지: 라운드 안내 2초 + 3·2·1 */
export const FLAG_LEAD_MS = 5000

/** 국기는 반복 사이에 쉬지 않고 이어서 나온다 */
export function flagTimeline(c: FlagConfig) {
  const memorizeMs = c.repeats * c.show * c.intervalMs
  const waitMs = c.waitSec * 1000
  return { leadMs: FLAG_LEAD_MS, memorizeMs, waitMs, pickAtMs: FLAG_LEAD_MS + memorizeMs + waitMs }
}

export type FlagPhase =
  | { kind: "intro" }
  | { kind: "count"; n: number }
  | { kind: "flag"; lap: number; index: number }
  | { kind: "wait"; secondsLeft: number }
  | { kind: "pick" }

/** 문제를 낸 지 ms 가 지났을 때 보여 줄 장면 */
export function flagPhaseAt(c: FlagConfig, ms: number): FlagPhase {
  const t = flagTimeline(c)
  if (ms < t.leadMs - 3000) return { kind: "intro" }
  if (ms < t.leadMs) return { kind: "count", n: Math.ceil((t.leadMs - ms) / 1000) }
  const m = ms - t.leadMs
  if (m < t.memorizeMs) {
    const n = Math.floor(m / c.intervalMs)
    return { kind: "flag", lap: Math.floor(n / c.show) + 1, index: n % c.show }
  }
  const sinceWait = ms - t.leadMs - t.memorizeMs
  if (sinceWait < t.waitMs) return { kind: "wait", secondsLeft: Math.ceil((t.waitMs - sinceWait) / 1000) }
  return { kind: "pick" }
}
