import { describe, expect, test } from "vitest"
import { createCamera, updateCamera } from "./camera"
import { advance, candidateId, createRace, MAX_PLAYERS, PALETTE, ranking, startRace, startSlots, type Criterion } from "./engine"
import {
  CHUTE_KINDS,
  FINISH_KINDS,
  generateMap,
  makeItem,
  mulberry32,
  SECTION_KINDS,
  shuffleOrder,
  shutterClosed,
  type FinishKind,
  type MapOptions,
  type SectionKind,
} from "./map"

const makePlayers = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, color: PALETTE[i % PALETTE.length] }))

/** 시드를 고정한 장치 목록으로 맵 옵션을 만든다 */
function opts(seed: number, sections: SectionKind[] = [...SECTION_KINDS], finish: FinishKind[] = [], extra: Partial<MapOptions> = {}): MapOptions {
  const random = mulberry32(seed)
  return {
    sections: sections.map((k) => makeItem(k, random)),
    finish: finish.map((k) => makeItem(k, random)),
    density: 50,
    chaos: 40,
    ...extra,
  }
}

/** 실제 화면처럼 1/60초씩 흘려 레이스를 끝까지 돌린다 */
function runRace(options: MapOptions, criterion: Criterion, players = 8, raceSeed = 7) {
  const map = generateMap(options)
  const random = mulberry32(raceSeed)
  const race = createRace(map, makePlayers(players), criterion, random)
  startRace(race)
  let real = 0
  let closeup = 0
  while (race.phase !== "finished" && real < 200) {
    advance(race, 1 / 60, random)
    real += 1 / 60
    if (race.closeup) closeup += 1 / 60
  }
  return { race, real, closeup }
}

describe("generateMap", () => {
  test("같은 장치 목록이면 같은 맵", () => {
    expect(generateMap(opts(1234))).toEqual(generateMap(opts(1234)))
  })

  test("넣은 순서·중복 그대로 구간이 생긴다", () => {
    const map = generateMap(opts(1, ["spin", "pegs", "spin", "spin"]))
    expect(map.dividers.map((d) => d.label)).toEqual([
      "구간 1 · 회전 날개",
      "구간 2 · 핀 숲",
      "구간 3 · 회전 날개",
      "구간 4 · 회전 날개",
      "결승 통로",
    ])
  })

  test("장치가 없어도 출발 게이트와 결승 통로만으로 맵이 된다", () => {
    const map = generateMap(opts(1, [], []))
    expect(map.dividers.map((d) => d.label)).toEqual(["결승 통로"])
    expect(map.finishY).toBeGreaterThan(map.gateY)
    expect(map.chuteRight - map.chuteLeft).toBe(92)
  })

  test("순서를 바꿔도 각 장치의 배치는 그대로다", () => {
    const o = opts(5, ["spin", "bump"])
    const swapped = { ...o, sections: [o.sections[1], o.sections[0]] }
    const a = generateMap(o)
    const b = generateMap(swapped)
    const shift = (b.bumpers[0].y - a.bumpers[0].y)
    expect(a.bumpers.map((x) => x.x)).toEqual(b.bumpers.map((x) => x.x))
    expect(b.bumpers.every((x, i) => Math.abs(x.y - a.bumpers[i].y - shift) < 1e-9)).toBe(true)
  })

  test("결승 방해물을 넣을수록 통로가 길어지고, 종류별로 만들어진다", () => {
    const base = generateMap(opts(3, [], []))
    const all = generateMap(opts(3, [], [...FINISH_KINDS].slice(0, 5)))
    expect(all.finishY - all.chuteTop).toBe(base.finishY - base.chuteTop + 5 * 130)
    const one = (k: FinishKind) => generateMap(opts(3, [], [k]))
    expect(one("turnstile").spinners).toHaveLength(1)
    expect(one("shutter").shutters).toHaveLength(1)
    expect(one("slider").sliders).toHaveLength(1)
    expect(one("bumper").bumpers).toHaveLength(1)
    expect(one("wind").winds).toHaveLength(1)
    expect(one("warp").warps).toHaveLength(1)
  })

  test("결승 통로 모양: 결승선 폭과 이름", () => {
    const shape = (chute: (typeof CHUTE_KINDS)[number]) => generateMap(opts(4, [], [], { chute }))
    const straight = shape("straight")
    expect(straight.finishRight - straight.finishLeft).toBe(92)
    expect(shape("taper").finishRight - shape("taper").finishLeft).toBe(36)
    expect(shape("fork").finishRight - shape("fork").finishLeft).toBe(140)
    expect(shape("zigzag").dividers.at(-1)?.label).toBe("결승 통로 · 지그재그")
    expect(straight.dividers.at(-1)?.label).toBe("결승 통로")
  })

  test("밀도가 높으면 장애물이 더 많다", () => {
    const count = (d: number) => {
      const m = generateMap(opts(99, ["pegs", "spin", "bump"], [], { density: d }))
      return m.pegs.length + m.bumpers.length + m.spinners.length
    }
    expect(count(100)).toBeGreaterThan(count(0))
  })
})

describe("shuffleOrder", () => {
  test("같은 항목으로 다른 순서를 만든다", () => {
    const items = ["a", "b", "c", "d"]
    for (let s = 0; s < 20; s++) {
      const next = shuffleOrder(items, mulberry32(s))
      expect([...next].sort()).toEqual(items)
      expect(next).not.toEqual(items)
    }
    expect(shuffleOrder(["a"])).toEqual(["a"])
  })
})

test("차단기는 닫힘 → 열림 → 다시 닫힘을 반복한다", () => {
  const s = { y: 0, left: 0, right: 84, fromLeft: true, period: 2, phase: 0 }
  expect(shutterClosed(s, 0)).toBe(1)
  expect(shutterClosed(s, 1.4)).toBe(0)
  expect(shutterClosed(s, 2)).toBe(1)
})

describe("startSlots", () => {
  test("30명도 서로 겹치지 않고 게이트 위에 놓인다", () => {
    const slots = startSlots(MAX_PLAYERS, 640, 90)
    for (const s of slots) expect(s.y).toBeLessThan(90)
    for (let i = 0; i < slots.length; i++)
      for (let j = i + 1; j < slots.length; j++)
        expect(Math.hypot(slots[i].x - slots[j].x, slots[i].y - slots[j].y)).toBeGreaterThan(22)
  })
})

describe("레이스", () => {
  test("출발 전에는 움직이지 않는다", () => {
    const race = createRace(generateMap(opts(1)), makePlayers(4), "first")
    const before = race.marbles.map((m) => m.y)
    advance(race, 1)
    expect(race.marbles.map((m) => m.y)).toEqual(before)
  })

  test("참가자가 없으면 당첨 후보도 없다", () => {
    expect(candidateId(createRace(generateMap(opts(1)), [], "last"))).toBe(-1)
  })

  test.each([
    ["first", 0, 0],
    ["first", 100, 100],
    ["last", 50, 40],
    ["last", 100, 0],
    ["last", 0, 100],
  ] as const)("%s 모드(밀도 %i, 변수 %i): 여러 맵에서 시간 안에 끝나고 당첨자가 정해진다", (criterion, density, chaos) => {
    for (let seed = 1000; seed < 1010; seed++) {
      const kinds = shuffleOrder([...SECTION_KINDS], mulberry32(seed)).slice(0, 4)
      const { race, real, closeup } = runRace(opts(seed, kinds, [], { density, chaos }), criterion)
      expect(race.phase).toBe("finished")
      expect(real).toBeLessThan(40)
      expect(closeup).toBeGreaterThan(0)
      expect(race.marbles.every((m) => Number.isFinite(m.x) && Number.isFinite(m.y))).toBe(true)
      const r = ranking(race)
      expect(race.winner).toBe(criterion === "first" ? race.finished[0] : r[r.length - 1].id)
      expect(candidateId(race)).toBe(race.winner)
    }
  })

  test.each(FINISH_KINDS)("결승 방해물 %s: 막혀도 결국 모두 끝난다", (kind) => {
    for (let seed = 0; seed < 6; seed++) {
      const { race, real } = runRace(opts(500 + seed, ["pegs"], [kind, kind]), seed % 2 ? "first" : "last", 8, seed)
      expect(race.phase).toBe("finished")
      expect(real).toBeLessThan(60)
    }
  })

  test.each(CHUTE_KINDS)("결승 통로 %s: 방해물과 함께여도 모두 끝난다", (chute) => {
    for (let seed = 0; seed < 8; seed++) {
      const finish: FinishKind[] = seed % 2 ? ["shutter", "turnstile"] : []
      const { race, real } = runRace(opts(700 + seed, ["pegs", "zig"], finish, { chute }), seed % 4 < 2 ? "first" : "last", 10, seed)
      expect(race.phase).toBe("finished")
      expect(real).toBeLessThan(60)
      expect(race.finished.length).toBeGreaterThanOrEqual(race.criterion === "first" ? 1 : 9)
    }
  })

  test("결승 방해물을 다섯 개 넣어도 끝난다", () => {
    for (let seed = 0; seed < 4; seed++) {
      const { race } = runRace(opts(900 + seed, ["zig", "spin"], ["warp", "wind", "shutter", "turnstile", "slider"]), "last", 12, seed)
      expect(race.phase).toBe("finished")
    }
  })

  test("되돌림 구멍에 빠지면 결승 통로 입구로 돌아간다", () => {
    const map = generateMap(opts(1, [], ["warp"]))
    const race = createRace(map, makePlayers(1), "first")
    startRace(race)
    const warp = map.warps[0]
    Object.assign(race.marbles[0], { x: warp.x, y: warp.y, vx: 0, vy: 0 })
    advance(race, 1 / 60)
    expect(race.marbles[0].y).toBeLessThan(warp.y - 300)
  })

  test("꼴등 모드: 당첨자는 마지막까지 남은 구슬", () => {
    const { race } = runRace(opts(2024), "last", 6)
    expect(race.finished.slice(0, 5)).not.toContain(race.winner)
  })

  test("30명도 끝까지 간다", () => {
    const { race } = runRace(opts(555), "last", 30)
    expect(race.phase).toBe("finished")
    expect(race.finished.length).toBeGreaterThanOrEqual(29)
  })

  test("구슬마다 당첨 기회가 있다(특정 자리에 쏠리지 않음)", () => {
    const wins = new Array(8).fill(0)
    for (let seed = 0; seed < 120; seed++) {
      wins[runRace(opts(3000 + seed), seed % 2 ? "first" : "last", 8, seed).race.winner!]++
    }
    for (const w of wins) expect(w).toBeGreaterThan(3)
  })
})

describe("카메라", () => {
  test("클로즈업 중에는 확대되고, 판 밖을 비추지 않는다", () => {
    const map = generateMap(opts(321, [...SECTION_KINDS], ["shutter", "wind"]))
    const random = mulberry32(5)
    const race = createRace(map, makePlayers(8), "first", random)
    const cam = createCamera(race, 640, 600)
    startRace(race)
    let maxZoom = 1
    while (race.phase !== "finished") {
      advance(race, 1 / 60, random)
      updateCamera(cam, race, "lead", 640, 600, 1 / 60)
      maxZoom = Math.max(maxZoom, cam.zoom)
      const hw = 640 / (2 * cam.zoom)
      const hh = 600 / (2 * cam.zoom)
      expect(cam.x - hw).toBeGreaterThanOrEqual(-0.001)
      expect(cam.x + hw).toBeLessThanOrEqual(map.width + 0.001)
      expect(cam.y - hh).toBeGreaterThanOrEqual(-0.001)
      expect(cam.y + hh).toBeLessThanOrEqual(map.height + 0.001)
    }
    expect(maxZoom).toBeGreaterThan(1.3)
  })
})

test("테마: 이름과 id 가 겹치지 않고 id 로 찾을 수 있다", async () => {
  const { THEMES, THEME_BY_ID } = await import("./themes")
  expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length)
  expect(new Set(THEMES.map((t) => t.name)).size).toBe(THEMES.length)
  for (const t of THEMES) expect(THEME_BY_ID[t.id]).toBe(t)
})
