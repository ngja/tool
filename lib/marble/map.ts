// 구슬 레이스 맵 생성기: 사용자가 넣은 장치 목록(순서·중복 그대로)으로 맵을 만든다.
// 장치마다 넣을 때 정한 시드가 있어, 순서를 바꿔도 각 장치의 배치는 그대로다.

export type SectionKind = "pegs" | "zig" | "spin" | "bump" | "funnel"
export type FinishKind = "turnstile" | "shutter" | "slider" | "bumper" | "wind" | "warp"
/** 결승 방해물을 지난 뒤 결승선 직전 통로의 모양 */
export type ChuteKind = "straight" | "taper" | "zigzag" | "fork"

export const SECTION_KINDS: SectionKind[] = ["pegs", "zig", "spin", "bump", "funnel"]
export const FINISH_KINDS: FinishKind[] = ["turnstile", "shutter", "slider", "bumper", "wind", "warp"]
export const CHUTE_KINDS: ChuteKind[] = ["straight", "taper", "zigzag", "fork"]

export const CHUTE_LABELS: Record<ChuteKind, { name: string; hint: string }> = {
  straight: { name: "곧은 통로", hint: "폭 그대로 곧게 내려가요" },
  taper: { name: "점점 좁아짐", hint: "한 개씩만 지나갈 만큼 좁아져요" },
  zigzag: { name: "지그재그", hint: "좌우로 꺾이며 내려가요" },
  fork: { name: "두 갈래", hint: "가운데 벽으로 두 길로 나뉘어요" },
}

export const SECTION_LABELS: Record<SectionKind, string> = {
  pegs: "핀 숲",
  zig: "지그재그",
  spin: "회전 날개",
  bump: "범퍼",
  funnel: "깔때기",
}

export const FINISH_LABELS: Record<FinishKind, { name: string; hint: string }> = {
  turnstile: { name: "회전문", hint: "통로를 막고 도는 문. 세로로 섰을 때만 지나가요" },
  shutter: { name: "차단기", hint: "닫혔다 열렸다 하는 막대" },
  slider: { name: "좌우 막대", hint: "통로 안을 좌우로 오가며 한쪽을 막아요" },
  bumper: { name: "튕김 범퍼", hint: "부딪히면 위로 세게 튕겨 내요" },
  wind: { name: "역풍", hint: "주기적으로 아래에서 바람이 불어 밀어 올려요" },
  warp: { name: "되돌림 구멍", hint: "빠지면 결승 통로 입구로 되돌아가요" },
}

export type MapItem<K extends string> = { id: string; kind: K; seed: number }
export type SectionItem = MapItem<SectionKind>
export type FinishItem = MapItem<FinishKind>

export type MapOptions = {
  sections: SectionItem[]
  finish: FinishItem[]
  /** 결승선 직전 통로 모양(없으면 곧은 통로) */
  chute?: ChuteKind
  /** 0~100: 핀 줄 수, 범퍼·날개 개수 */
  density: number
  /** 0~100: 날개 속도, 범퍼 반발력, 튕김 흔들림 */
  chaos: number
}

export type Peg = { x: number; y: number; r: number }
/** 두께 8px 의 레일(경사로·벽) */
export type Seg = { x1: number; y1: number; x2: number; y2: number }
/** 중심 (x, y) 를 축으로 각속도 w(rad/s) 로 도는 길이 2L 의 날개 */
export type Spinner = { x: number; y: number; L: number; w: number; a0: number }
export type Bumper = { x: number; y: number; r: number; boost: number }
/** 한쪽 벽에서 나와 통로를 가로막았다가 들어가는 막대 */
export type Shutter = { y: number; left: number; right: number; fromLeft: boolean; period: number; phase: number }
/** 통로 안을 좌우로 오가는 짧은 막대 */
export type Slider = { y: number; cx: number; half: number; amp: number; w: number; phase: number }
/** y1~y2 사이에서 주기적으로 위로 미는 바람 */
export type Wind = { x1: number; x2: number; y1: number; y2: number; period: number; phase: number; power: number }
/** 빠지면 toY 로 되돌아가는 구멍 */
export type Warp = { x: number; y: number; r: number; toY: number }
export type Divider = { y: number; label: string }

export type MarbleMap = {
  width: number
  height: number
  gateY: number
  finishY: number
  /** 결승선이 그어지는 가로 범위 */
  finishLeft: number
  finishRight: number
  chuteLeft: number
  chuteRight: number
  chuteTop: number
  pegs: Peg[]
  segs: Seg[]
  spinners: Spinner[]
  bumpers: Bumper[]
  shutters: Shutter[]
  sliders: Slider[]
  winds: Wind[]
  warps: Warp[]
  dividers: Divider[]
  jitter: number
}

export const MAP_WIDTH = 640
export const MAX_SECTIONS = 10
export const MAX_FINISH = 5
const CHUTE_WIDTH = 92
const FINISH_SLOT = 130

export function mulberry32(seed: number): () => number {
  let a = seed | 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

let itemCounter = 0
export function makeItem<K extends string>(kind: K, random: () => number = Math.random): MapItem<K> {
  itemCounter += 1
  return { id: `${kind}-${itemCounter}-${Math.floor(random() * 1e9)}`, kind, seed: Math.floor(random() * 2 ** 31) }
}

/** 순서를 무작위로 섞는다. 2개 이상이면 지금과 다른 순서가 나오도록 몇 번 다시 섞는다 */
export function shuffleOrder<T>(items: T[], random: () => number = Math.random): T[] {
  if (items.length < 2) return items.slice()
  for (let attempt = 0; attempt < 10; attempt++) {
    const next = items.slice()
    for (let i = next.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1))
      ;[next[i], next[j]] = [next[j], next[i]]
    }
    if (next.some((v, i) => v !== items[i])) return next
  }
  return items.slice(1).concat(items[0])
}

/** 판의 시간 t(초)에 차단기가 통로를 얼마나 막고 있는지(0: 열림, 1: 다 막음) */
export function shutterClosed(s: Shutter, t: number) {
  const p = (((t / s.period + s.phase) % 1) + 1) % 1
  if (p < 0.4) return 1
  if (p < 0.55) return 1 - (p - 0.4) / 0.15
  if (p < 0.85) return 0
  return (p - 0.85) / 0.15
}

export function shutterEnds(s: Shutter, t: number) {
  const len = (s.right - s.left) * shutterClosed(s, t)
  return s.fromLeft ? { x1: s.left, x2: s.left + len } : { x1: s.right - len, x2: s.right }
}

export function sliderState(s: Slider, t: number) {
  const a = s.w * t + s.phase
  return { x: s.cx + s.amp * Math.sin(a), vx: s.amp * s.w * Math.cos(a) }
}

export function windOn(w: Wind, t: number) {
  const p = (((t / w.period + w.phase) % 1) + 1) % 1
  return p < 0.5
}

export function generateMap(options: MapOptions): MarbleMap {
  const W = MAP_WIDTH
  const dens = 0.5 + clamp(options.density, 0, 100) / 100
  const ch = clamp(options.chaos, 0, 100) / 100
  const bumperBoost = 260 + ch * 380

  const map: MarbleMap = {
    width: W,
    height: 0,
    gateY: 90,
    finishY: 0,
    finishLeft: 0,
    finishRight: 0,
    chuteLeft: W / 2 - CHUTE_WIDTH / 2,
    chuteRight: W / 2 + CHUTE_WIDTH / 2,
    chuteTop: 0,
    pegs: [],
    segs: [],
    spinners: [],
    bumpers: [],
    shutters: [],
    sliders: [],
    winds: [],
    warps: [],
    dividers: [],
    jitter: 10 + ch * 40,
  }
  const { pegs, segs, spinners, bumpers } = map

  let y = 140
  options.sections.slice(0, MAX_SECTIONS).forEach((item, idx) => {
    const rnd = mulberry32(item.seed)
    map.dividers.push({ y, label: `구간 ${idx + 1} · ${SECTION_LABELS[item.kind]}` })
    if (item.kind === "pegs") {
      const rows = Math.round(4 + 3 * dens)
      const keep = Math.min(0.95, 0.55 + 0.3 * dens)
      for (let r = 0; r < rows; r++) {
        const off = rnd() * 64
        for (let x = 26 + off; x < W - 26; x += 64) {
          if (rnd() < keep) pegs.push({ x, y: y + 60 + r * 62 + (rnd() - 0.5) * 14, r: 7 })
        }
      }
      y += 60 + rows * 62
    } else if (item.kind === "zig") {
      let yy = y + 60
      let left = rnd() < 0.5
      const n = dens > 1.1 ? 4 : 3
      for (let i = 0; i < n; i++) {
        const gap = 105 + rnd() * 45
        const drop = 55 + rnd() * 50
        segs.push(left ? { x1: 0, y1: yy, x2: W - gap, y2: yy + drop } : { x1: W, y1: yy, x2: gap, y2: yy + drop })
        yy += drop + 85
        left = !left
      }
      y = yy
    } else if (item.kind === "spin") {
      const rows = 2
      const cnt = dens > 0.9 ? 3 : 2
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cnt; c++) {
          const L = 56 + rnd() * 16
          const cx = ((c + 0.5) * W) / cnt + (rnd() - 0.5) * 40
          const w = (1.5 + rnd() * 1.5) * (0.6 + ch) * (rnd() < 0.5 ? -1 : 1)
          spinners.push({ x: clamp(cx, L + 16, W - L - 16), y: y + 110 + r * 200 + (rnd() - 0.5) * 30, L, w, a0: rnd() * 3 })
        }
      }
      y += 110 + rows * 200
    } else if (item.kind === "bump") {
      const cnt = Math.round(3 + 3 * dens)
      const local: Bumper[] = []
      for (let tries = 0; local.length < cnt && tries < 400; tries++) {
        const b = { x: 50 + rnd() * (W - 100), y: y + 70 + rnd() * 330, r: 18 + rnd() * 8, boost: bumperBoost }
        if (local.every((o) => Math.hypot(o.x - b.x, o.y - b.y) > 96)) local.push(b)
      }
      bumpers.push(...local)
      y += 450
    } else {
      const gc = 150 + rnd() * 340
      const gw = 66 + rnd() * 30
      segs.push({ x1: 0, y1: y + 50, x2: gc - gw / 2, y2: y + 250 }, { x1: W, y1: y + 50, x2: gc + gw / 2, y2: y + 250 })
      for (let i = 0; i < 3; i++) pegs.push({ x: 120 + rnd() * 400, y: y + 300 + i * 40, r: 7 })
      y += 400
    }
  })

  // 결승 통로: 판 전체 폭에서 좁은 통로로 모인 뒤, 방해물을 지나 결승선을 통과한다
  const chute = options.chute ?? "straight"
  map.dividers.push({ y, label: chute === "straight" ? "결승 통로" : `결승 통로 · ${CHUTE_LABELS[chute].name}` })
  const y0 = y + 40
  const { chuteLeft: CL, chuteRight: CR } = map
  const cx = W / 2
  const inner = { left: CL + 4, right: CR - 4 }
  map.chuteTop = y0 + 260
  segs.push({ x1: 0, y1: y0, x2: CL, y2: map.chuteTop }, { x1: W, y1: y0, x2: CR, y2: map.chuteTop })
  pegs.push({ x: cx, y: y0 + 150, r: 8 })

  let slot = map.chuteTop + 60
  options.finish.slice(0, MAX_FINISH).forEach((item) => {
    const rnd = mulberry32(item.seed)
    const sy = slot + FINISH_SLOT / 2
    const speed = 0.7 + 0.6 * ch
    if (item.kind === "turnstile") {
      spinners.push({ x: cx, y: sy, L: 40, w: (2 + rnd()) * speed * (rnd() < 0.5 ? -1 : 1), a0: rnd() * 3 })
    } else if (item.kind === "shutter") {
      map.shutters.push({ y: sy, left: inner.left, right: inner.right, fromLeft: rnd() < 0.5, period: 2.2 + rnd() * 0.8, phase: rnd() })
    } else if (item.kind === "slider") {
      map.sliders.push({ y: sy, cx, half: 22, amp: 20, w: (2 + rnd() * 1.5) * speed, phase: rnd() * 6 })
    } else if (item.kind === "bumper") {
      bumpers.push({ x: cx + (rnd() - 0.5) * 16, y: sy, r: 14, boost: bumperBoost + 150 })
    } else if (item.kind === "wind") {
      map.winds.push({ x1: inner.left, x2: inner.right, y1: sy - 62, y2: sy + 62, period: 2.4 + rnd() * 0.6, phase: rnd(), power: 3600 + ch * 900 })
    } else {
      map.warps.push({ x: cx, y: sy, r: 15, toY: y0 + 30 })
    }
    slot += FINISH_SLOT
  })

  // 방해물 구간은 곧은 통로, 그 뒤 결승선까지는 고른 모양으로 잇는다
  const y1 = slot
  const wall = (pts: [number, number][]) => {
    for (let i = 0; i < pts.length - 1; i++) segs.push({ x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1] })
  }
  const half = CHUTE_WIDTH / 2
  if (chute === "taper") {
    const narrow = 18
    map.finishY = y1 + 240
    wall([[CL, map.chuteTop], [CL, y1], [cx - narrow, y1 + 200], [cx - narrow, map.finishY]])
    wall([[CR, map.chuteTop], [CR, y1], [cx + narrow, y1 + 200], [cx + narrow, map.finishY]])
    map.finishLeft = cx - narrow
    map.finishRight = cx + narrow
  } else if (chute === "zigzag") {
    const offsets = [0, 60, -60, 0]
    const pts = offsets.map((o, i) => [cx + o, y1 + i * 90] as const)
    map.finishY = y1 + (offsets.length - 1) * 90 + 40
    wall([[CL, map.chuteTop], ...pts.map(([x, py]) => [x - half, py] as [number, number]), [CL, map.finishY]])
    wall([[CR, map.chuteTop], ...pts.map(([x, py]) => [x + half, py] as [number, number]), [CR, map.finishY]])
    map.finishLeft = CL
    map.finishRight = CR
  } else if (chute === "fork") {
    const flare = 24
    map.finishY = y1 + 260
    wall([[CL, map.chuteTop], [CL, y1], [CL - flare, y1 + 60], [CL - flare, map.finishY]])
    wall([[CR, map.chuteTop], [CR, y1], [CR + flare, y1 + 60], [CR + flare, map.finishY]])
    // 가운데 벽: 위 끝에 부딪힌 구슬이 어느 쪽으로 갈지 갈린다
    segs.push({ x1: cx, y1: y1 + 70, x2: cx, y2: map.finishY })
    map.finishLeft = CL - flare
    map.finishRight = CR + flare
  } else {
    map.finishY = y1 + 100
    wall([[CL, map.chuteTop], [CL, map.finishY]])
    wall([[CR, map.chuteTop], [CR, map.finishY]])
    map.finishLeft = CL
    map.finishRight = CR
  }
  map.height = map.finishY + 150
  // 결승선을 지난 구슬이 모이는 바닥
  segs.push({ x1: 0, y1: map.height - 14, x2: W, y2: map.height - 14 })
  return map
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}
