import fs from "node:fs"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { FLAGS } from "./flags"
import {
  FLAG_DIFFICULTIES,
  FLAG_DIFFICULTY_ORDER,
  FLAG_LEAD_MS,
  flagName,
  flagPhaseAt,
  flagTimeline,
  generateFlagRound,
  IDENTICAL_PAIRS,
  isLookalike,
  LOOKALIKE_GROUPS,
  mulberry32,
  nextStage,
  pickOrder,
  regularTotals,
  scorePicks,
  type PlayedRound,
} from "./flag-memory"

describe("국기 데이터", () => {
  it("197개국, 코드 중복 없음, 모든 그림 파일이 있다", () => {
    expect(FLAGS).toHaveLength(197)
    expect(new Set(FLAGS.map((f) => f.code)).size).toBe(197)
    for (const f of FLAGS) {
      expect(f.code).toMatch(/^[a-z]{2}$/)
      expect(f.name.length).toBeGreaterThan(0)
      expect(fs.existsSync(path.join(process.cwd(), "public", "flags", `${f.code}.svg`)), f.code).toBe(true)
    }
    expect(flagName("kr")).toBe("대한민국")
    expect(flagName("au")).toBe("호주")
  })

  it("닮은 국기 묶음은 모두 목록에 있는 국기이고 겹치지 않는다", () => {
    const codes = new Set(FLAGS.map((f) => f.code))
    const all = LOOKALIKE_GROUPS.flat()
    all.forEach((code) => expect(codes.has(code), code).toBe(true))
    expect(new Set(all).size).toBe(all.length)
    LOOKALIKE_GROUPS.forEach((g) => expect(g.length).toBeGreaterThanOrEqual(2))
    // 똑같은 쌍은 같은 닮은 국기 묶음 안에 있다(기본 규칙으로 이미 같이 안 나온다)
    for (const [a, b] of IDENTICAL_PAIRS) expect(isLookalike(a, b), `${a}-${b}`).toBe(true)
  })
})

describe("generateFlagRound", () => {
  for (const d of FLAG_DIFFICULTY_ORDER) {
    const c = FLAG_DIFFICULTIES[d]
    it(`${c.label}: 외울 국기 ${c.show}개가 ${c.rows}×${c.cols} 판에 모두 있고, 중복·닮은 국기 없음`, () => {
      for (let seed = 1; seed <= 200; seed++) {
        const r = generateFlagRound(d, mulberry32(seed))
        expect(r.shown).toHaveLength(c.show)
        expect(r.grid).toHaveLength(c.rows * c.cols)
        expect(new Set(r.grid).size).toBe(r.grid.length)
        expect(new Set(r.shown).size).toBe(c.show)
        // 판에는 외울 국기 중 고를 수 있는 개수만큼만
        expect(r.grid.filter((code) => r.shown.includes(code))).toHaveLength(c.picks)
        // 닮은 국기는 외울 국기와 판을 통틀어 하나만
        const all = new Set([...r.shown, ...r.grid])
        for (const g of LOOKALIKE_GROUPS) expect([...all].filter((code) => g.includes(code)).length).toBeLessThanOrEqual(1)
      }
    })
  }

  for (const d of FLAG_DIFFICULTY_ORDER) {
    const c = FLAG_DIFFICULTIES[d]
    it(`${c.label} 헷갈리는 국기 넣기: 외울 국기와 닮은 함정 ${c.confusers}개, 똑같은 쌍은 없음`, () => {
      const identical = new Set(IDENTICAL_PAIRS.flatMap(([a, b]) => [`${a}:${b}`, `${b}:${a}`]))
      for (let seed = 1; seed <= 200; seed++) {
        const r = generateFlagRound(d, mulberry32(seed), [], { confusing: true })
        expect(r.shown).toHaveLength(c.show)
        expect(r.grid).toHaveLength(c.rows * c.cols)
        expect(new Set(r.grid).size).toBe(r.grid.length)
        expect(new Set(r.shown).size).toBe(c.show)
        expect(r.grid.filter((code) => r.shown.includes(code))).toHaveLength(c.picks)
        const decoys = r.grid.filter((code) => !r.shown.includes(code))
        // 닮은 함정은 외울 국기 하나에 하나씩, 정확히 confusers 개
        expect(decoys.filter((x) => r.shown.some((s) => isLookalike(s, x)))).toHaveLength(c.confusers)
        const all = [...new Set([...r.shown, ...r.grid])]
        for (const g of LOOKALIKE_GROUPS) expect(all.filter((code) => g.includes(code)).length).toBeLessThanOrEqual(2)
        for (const a of all) for (const b of all) expect(identical.has(`${a}:${b}`), `${a}-${b}`).toBe(false)
      }
    })
  }

  it("헷갈리는 국기 넣기도 앞 라운드에 나온 국기를 되도록 피한다", () => {
    const rnd = mulberry32(5)
    const used = new Set<string>()
    for (let i = 0; i < 3; i++) {
      const r = generateFlagRound("normal", rnd, used, { confusing: true })
      const all = [...r.shown, ...r.grid]
      all.forEach((code) => expect(used.has(code), code).toBe(false))
      all.forEach((code) => used.add(code))
      expect(r.grid.filter((x) => !r.shown.includes(x) && r.shown.some((s) => isLookalike(s, x)))).toHaveLength(3)
    }
  })

  it("앞 라운드에 나온 국기는 다시 쓰지 않는다", () => {
    const rnd = mulberry32(3)
    const used = new Set<string>()
    for (let i = 0; i < 4; i++) {
      const r = generateFlagRound("hard", rnd, used)
      const all = [...r.shown, ...r.grid]
      all.forEach((code) => expect(used.has(code)).toBe(false))
      all.forEach((code) => used.add(code))
    }
  })

  it("남은 국기가 모자라면 이미 나온 국기도 쓴다", () => {
    const used = FLAGS.slice(0, 190).map((f) => f.code)
    const r = generateFlagRound("hard", mulberry32(1), used)
    expect(r.grid).toHaveLength(36)
  })

  it("같은 시드면 같은 라운드", () => {
    expect(generateFlagRound("normal", mulberry32(7))).toEqual(generateFlagRound("normal", mulberry32(7)))
  })
})

describe("scorePicks", () => {
  const round = { shown: ["kr", "jp", "us"], grid: ["kr", "jp", "us", "fr", "de", "br"] }
  it("맞힌 국기 수, 중복은 한 번, 최대 개수까지만", () => {
    expect(scorePicks(round, ["kr", "fr", "us"], 3)).toBe(2)
    expect(scorePicks(round, ["kr", "kr"], 3)).toBe(1)
    expect(scorePicks(round, ["fr", "kr", "jp", "us"], 3)).toBe(2) // 넷째는 세지 않는다
    expect(scorePicks(round, [], 3)).toBe(0)
  })
})

describe("nextStage", () => {
  const players = ["a", "b", "c"]
  const reg = (scores: Record<string, number>): PlayedRound => ({ participants: players, scores, overtime: false })
  const ot = (scores: Record<string, number>): PlayedRound => ({ participants: Object.keys(scores), scores, overtime: true })

  it("정규 3라운드까지는 모두 참가", () => {
    expect(nextStage(players, [])).toEqual({ kind: "round", participants: players, overtime: false, number: 1 })
    expect(nextStage(players, [reg({ a: 1, b: 2, c: 3 }), reg({ a: 1, b: 2, c: 3 })])).toMatchObject({ kind: "round", number: 3 })
  })

  it("합계 꼴찌 1명이 탈락", () => {
    const h = [reg({ a: 3, b: 2, c: 4 }), reg({ a: 3, b: 2, c: 1 }), reg({ a: 1, b: 2, c: 1 })]
    expect(regularTotals(players, h)).toEqual({ a: 7, b: 6, c: 6 })
    const h2 = [reg({ a: 3, b: 2, c: 4 }), reg({ a: 3, b: 1, c: 1 }), reg({ a: 1, b: 2, c: 1 })]
    expect(nextStage(players, h2)).toEqual({ kind: "done", eliminated: "b" })
  })

  it("꼴찌 동점이면 그 사람들만 연장전, 연장전 점수로 가린다", () => {
    const h = [reg({ a: 3, b: 2, c: 2 }), reg({ a: 3, b: 2, c: 2 }), reg({ a: 1, b: 2, c: 2 })]
    expect(nextStage(players, h)).toEqual({ kind: "round", participants: ["b", "c"], overtime: true, number: 1 })
    expect(nextStage(players, [...h, ot({ b: 2, c: 2 })])).toEqual({ kind: "round", participants: ["b", "c"], overtime: true, number: 2 })
    expect(nextStage(players, [...h, ot({ b: 2, c: 2 }), ot({ b: 1, c: 3 })])).toEqual({ kind: "done", eliminated: "b" })
  })

  it("셋이 동점인 연장전에서 둘이 다시 꼴찌면 둘만 다음 연장전", () => {
    const h = [reg({ a: 1, b: 1, c: 1 }), reg({ a: 1, b: 1, c: 1 }), reg({ a: 1, b: 1, c: 1 })]
    expect(nextStage(players, [...h, ot({ a: 3, b: 1, c: 1 })])).toEqual({ kind: "round", participants: ["b", "c"], overtime: true, number: 2 })
  })

  it("혼자면 탈락자 없이 끝", () => {
    const h = [1, 2, 3].map(() => ({ participants: ["me"], scores: { me: 2 }, overtime: false }))
    expect(nextStage(["me"], h)).toEqual({ kind: "done", eliminated: null })
  })
})

describe("pickOrder", () => {
  it("라운드마다 첫 순서가 돈다", () => {
    expect(pickOrder(["a", "b", "c"], 0)).toEqual(["a", "b", "c"])
    expect(pickOrder(["a", "b", "c"], 1)).toEqual(["b", "c", "a"])
    expect(pickOrder(["a", "b", "c"], 4)).toEqual(["b", "c", "a"])
    expect(pickOrder([], 2)).toEqual([])
  })
})

describe("온라인 시간표", () => {
  const c = FLAG_DIFFICULTIES.normal
  it("중: 안내 5초 + 국기 10개 × 1초 × 3번(쉬지 않고) + 대기 3초 = 38초 뒤 고르기", () => {
    expect(flagTimeline(c)).toEqual({ leadMs: 5000, memorizeMs: 30000, waitMs: 3000, pickAtMs: 38000 })
    expect(flagTimeline(FLAG_DIFFICULTIES.easy).pickAtMs).toBe(5000 + 15000 + 3000)
    expect(flagTimeline(FLAG_DIFFICULTIES.hard).pickAtMs).toBe(5000 + 36000 + 3000)
  })

  it("시각마다 장면", () => {
    expect(flagPhaseAt(c, 0)).toEqual({ kind: "intro" })
    expect(flagPhaseAt(c, 2100)).toEqual({ kind: "count", n: 3 })
    expect(flagPhaseAt(c, 4999)).toEqual({ kind: "count", n: 1 })
    expect(flagPhaseAt(c, FLAG_LEAD_MS)).toEqual({ kind: "flag", lap: 1, index: 0 })
    expect(flagPhaseAt(c, FLAG_LEAD_MS + 9999)).toEqual({ kind: "flag", lap: 1, index: 9 })
    expect(flagPhaseAt(c, FLAG_LEAD_MS + 10000)).toEqual({ kind: "flag", lap: 2, index: 0 }) // 바로 이어서
    expect(flagPhaseAt(c, FLAG_LEAD_MS + 20000)).toEqual({ kind: "flag", lap: 3, index: 0 })
    expect(flagPhaseAt(c, FLAG_LEAD_MS + 29999)).toEqual({ kind: "flag", lap: 3, index: 9 })
    expect(flagPhaseAt(c, FLAG_LEAD_MS + 30000)).toEqual({ kind: "wait", secondsLeft: 3 })
    expect(flagPhaseAt(c, 37500)).toEqual({ kind: "wait", secondsLeft: 1 })
    expect(flagPhaseAt(c, 38000)).toEqual({ kind: "pick" })
    expect(flagPhaseAt(c, 999999)).toEqual({ kind: "pick" })
  })

  it("모든 국기가 회차마다 순서대로 한 번씩 1초 나온다", () => {
    for (const d of FLAG_DIFFICULTY_ORDER) {
      const cfg = FLAG_DIFFICULTIES[d]
      const seen: string[] = []
      for (let ms = 0; ms < flagTimeline(cfg).pickAtMs; ms += 100) {
        const ph = flagPhaseAt(cfg, ms)
        if (ph.kind === "flag") seen.push(`${ph.lap}:${ph.index}`)
      }
      // 0.1초 간격 표본이라 국기마다 10번
      for (let lap = 1; lap <= cfg.repeats; lap++)
        for (let i = 0; i < cfg.show; i++) expect(seen.filter((x) => x === `${lap}:${i}`)).toHaveLength(10)
    }
  })
})
