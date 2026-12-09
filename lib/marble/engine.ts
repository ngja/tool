// 구슬 레이스 물리와 진행: 화면과 분리된 순수 로직(테스트 가능)

import { shutterEnds, sliderState, windOn, type MarbleMap } from "./map"

export type Criterion = "first" | "last"
export type CameraMode = "lead" | "last"
export type Player = { name: string; color: string }

export type Marble = Player & {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  /** 결승선 통과 여부 */
  done: boolean
  /** 결승선 통과 시각(레이스 시간, 초) */
  finishTime: number
  still: number
}

/** ready: 출발 전, racing: 진행 중, decided: 당첨 확정 직후 연출, finished: 결과 표시 */
export type RacePhase = "ready" | "racing" | "decided" | "finished"

export type Race = {
  map: MarbleMap
  criterion: Criterion
  marbles: Marble[]
  phase: RacePhase
  /** 레이스 시간(초). 슬로모션 중에는 느리게 흐른다 */
  t: number
  /** 결승선 통과 순서(구슬 id) */
  finished: number[]
  winner: number | null
  /** 확정 순간 클로즈업할 구슬(결승선을 막 통과한 구슬) */
  decidedFocus: number | null
  /** 확정 후 흐른 실제 시간(초) */
  sinceDecided: number
  decidedAt: number
  closeup: boolean
  closeupTarget: number | null
  closeFor: number
  bumperLitUntil: number[]
  warpLitUntil: number[]
}

export const MARBLE_RADIUS = 11
export const MIN_PLAYERS = 2
export const MAX_PLAYERS = 30
export const SLOW_MOTION = 0.25
export const CLOSEUP_ZOOM = 1.8
/** 결정적인 구슬이 결승선에서 이만큼(px) 안으로 들어오면 클로즈업 */
export const CLOSEUP_RANGE = 270
/** 슬로모션이 너무 길어지지 않도록 하는 상한(실제 초) */
export const CLOSEUP_MAX = 3.6
const DECIDED_CLOSEUP = 1.0
const DECIDED_HOLD = 1.7
const TIME_LIMIT = 90
const GRAVITY = 1300
const MAX_SPEED = 1100
const SUBSTEPS = 4
const RAIL_HALF = 4

export const PALETTE = [
  "#e4572e", "#2a9d8f", "#3a6ea5", "#8e6bb5", "#e9a23b", "#f2d14b",
  "#7fb3d5", "#4f8a3c", "#d1495b", "#6c757d", "#b5838d", "#00a6a6",
]

/** 출발 게이트 위 구슬 자리: 한 줄에 최대 12개, 위로 쌓는다 */
export function startSlots(count: number, width: number, gateY: number) {
  const perRow = 12
  const slots: { x: number; y: number }[] = []
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / perRow)
    const inRow = Math.min(perRow, count - row * perRow)
    const col = i % perRow
    const step = width / inRow
    slots.push({ x: step * (col + 0.5), y: gateY - 24 - row * 26 })
  }
  return slots
}

export function createRace(map: MarbleMap, players: Player[], criterion: Criterion, random: () => number = Math.random): Race {
  const slots = startSlots(players.length, map.width, map.gateY)
    .map((s) => [random(), s] as const)
    .sort((a, b) => a[0] - b[0])
    .map(([, s]) => s)
  return {
    map,
    criterion,
    marbles: players.map((p, id) => ({
      ...p,
      id,
      x: slots[id].x + (random() - 0.5) * 6,
      y: slots[id].y,
      vx: (random() - 0.5) * 60,
      vy: 0,
      done: false,
      finishTime: 0,
      still: 0,
    })),
    phase: "ready",
    t: 0,
    finished: [],
    winner: null,
    decidedFocus: null,
    sinceDecided: 0,
    decidedAt: 0,
    closeup: false,
    closeupTarget: null,
    closeFor: 0,
    bumperLitUntil: map.bumpers.map(() => -1),
    warpLitUntil: map.warps.map(() => -1),
  }
}

export function startRace(race: Race) {
  if (race.phase === "ready") race.phase = "racing"
}

/** 결승 통과 순서대로, 아직 달리는 구슬은 결승선에 가까운 순서로 */
export function ranking(race: Race): Marble[] {
  const done = race.finished.map((id) => race.marbles[id])
  const running = race.marbles.filter((m) => !m.done).sort((a, b) => b.y - a.y)
  return done.concat(running)
}

/** 지금 이대로 끝나면 당첨될 구슬(구슬이 없으면 -1) */
export function candidateId(race: Race): number {
  if (race.winner !== null) return race.winner
  const r = ranking(race)
  if (r.length === 0) return -1
  return race.criterion === "first" ? r[0].id : r[r.length - 1].id
}

/** dt: 실제로 흐른 시간(초). 클로즈업 중에는 물리가 SLOW_MOTION 배로 흐른다 */
export function advance(race: Race, dt: number, random: () => number = Math.random) {
  if (race.phase === "ready") return
  const h = (dt * (race.closeup ? SLOW_MOTION : 1)) / SUBSTEPS
  for (let i = 0; i < SUBSTEPS; i++) step(race, h, random)
  afterStep(race, dt, random)
}

function step(race: Race, h: number, random: () => number) {
  const { map } = race
  race.t += h
  const R = MARBLE_RADIUS
  for (const m of race.marbles) {
    m.vy += GRAVITY * h
    for (const w of map.winds) {
      if (m.x > w.x1 && m.x < w.x2 && m.y > w.y1 && m.y < w.y2 && windOn(w, race.t)) {
        m.vy -= w.power * h
        m.vx += (random() - 0.5) * 30 * h * 60
      }
    }
    m.vx *= 0.9995
    m.x += m.vx * h
    m.y += m.vy * h
    if (m.x < R + 3) {
      m.x = R + 3
      m.vx = Math.abs(m.vx) * 0.5
    }
    if (m.x > map.width - R - 3) {
      m.x = map.width - R - 3
      m.vx = -Math.abs(m.vx) * 0.5
    }
    for (const p of map.pegs) hitCircle(m, p.x, p.y, p.r, 0.45, 0, map.jitter, random)
    map.bumpers.forEach((b, i) => {
      if (hitCircle(m, b.x, b.y, b.r, 0.6, b.boost, map.jitter, random)) race.bumperLitUntil[i] = race.t + 0.15
    })
    for (const s of map.segs) hitSeg(m, s.x1, s.y1, s.x2, s.y2, 0.3, 0, 0, 0)
    for (const s of map.shutters) {
      if (Math.abs(m.y - s.y) > 20) continue
      const { x1, x2 } = shutterEnds(s, race.t)
      if (x2 - x1 > 2) hitSeg(m, x1, s.y, x2, s.y, 0.3, 0, 0, 0)
    }
    for (const s of map.sliders) {
      if (Math.abs(m.y - s.y) > 20) continue
      const { x, vx } = sliderState(s, race.t)
      hitSeg(m, x - s.half, s.y, x + s.half, s.y, 0.3, 0, 0, 0, vx)
    }
    for (const sp of map.spinners) {
      if (Math.abs(m.y - sp.y) > sp.L + 20) continue
      const a = sp.a0 + sp.w * race.t
      const ex = Math.cos(a) * sp.L
      const ey = Math.sin(a) * sp.L
      hitSeg(m, sp.x - ex, sp.y - ey, sp.x + ex, sp.y + ey, 0.4, sp.w, sp.x, sp.y)
    }
    map.warps.forEach((w, i) => {
      if (!m.done && Math.hypot(m.x - w.x, m.y - w.y) < w.r + 2) {
        m.x = 140 + random() * (map.width - 280)
        m.y = w.toY
        m.vx = (random() - 0.5) * 120
        m.vy = 0
        race.warpLitUntil[i] = race.t + 0.3
      }
    })
    const v = Math.hypot(m.vx, m.vy)
    if (v > MAX_SPEED) {
      m.vx *= MAX_SPEED / v
      m.vy *= MAX_SPEED / v
    }
    if (!m.done && m.y > map.finishY) {
      m.done = true
      m.finishTime = race.t
      race.finished.push(m.id)
    }
  }
  const all = race.marbles
  const D = R * 2
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i]
      const b = all[j]
      const dx = b.x - a.x
      const dy = b.y - a.y
      if (Math.abs(dx) >= D || Math.abs(dy) >= D) continue
      const d = Math.hypot(dx, dy)
      if (d >= D || d < 0.001) continue
      const nx = dx / d
      const ny = dy / d
      const o = (D - d) / 2
      a.x -= nx * o
      a.y -= ny * o
      b.x += nx * o
      b.y += ny * o
      const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny
      if (rv < 0) {
        const k = (-1.7 * rv) / 2
        a.vx -= k * nx
        a.vy -= k * ny
        b.vx += k * nx
        b.vy += k * ny
      }
    }
  }
}

function hitCircle(m: Marble, x: number, y: number, r: number, e: number, boost: number, jitter: number, random: () => number) {
  const dx = m.x - x
  const dy = m.y - y
  const min = MARBLE_RADIUS + r
  if (Math.abs(dx) > min || Math.abs(dy) > min) return false
  const d = Math.hypot(dx, dy)
  if (d >= min || d < 0.001) return false
  const nx = dx / d
  const ny = dy / d
  m.x = x + nx * min
  m.y = y + ny * min
  const vn = m.vx * nx + m.vy * ny
  if (vn >= 0) return false
  m.vx -= (1 + e) * vn * nx
  m.vy -= (1 + e) * vn * ny
  m.vx += (random() - 0.5) * jitter
  if (boost) {
    m.vx += nx * boost
    m.vy += ny * boost
  }
  return true
}

/** w ≠ 0 이면 (cx, cy) 를 축으로 도는 선분, lvx ≠ 0 이면 좌우로 움직이는 선분: 접점의 표면 속도를 반영해 튕긴다 */
function hitSeg(m: Marble, x1: number, y1: number, x2: number, y2: number, e: number, w: number, cx: number, cy: number, lvx = 0) {
  const dx = x2 - x1
  const dy = y2 - y1
  const t = Math.max(0, Math.min(1, ((m.x - x1) * dx + (m.y - y1) * dy) / (dx * dx + dy * dy)))
  const px = x1 + t * dx
  const py = y1 + t * dy
  const ex = m.x - px
  const ey = m.y - py
  const min = MARBLE_RADIUS + RAIL_HALF
  if (Math.abs(ex) >= min || Math.abs(ey) >= min) return
  const d = Math.hypot(ex, ey)
  if (d >= min || d < 0.001) return
  const nx = ex / d
  const ny = ey / d
  m.x = px + nx * min
  m.y = py + ny * min
  const svx = (w ? -w * (py - cy) : 0) + lvx
  const svy = w ? w * (px - cx) : 0
  const vn = (m.vx - svx) * nx + (m.vy - svy) * ny
  if (vn < 0) {
    m.vx -= (1 + e) * vn * nx
    m.vy -= (1 + e) * vn * ny
  }
}

function decide(race: Race, winner: number, focus: number) {
  race.winner = winner
  race.decidedFocus = focus
  race.phase = "decided"
  race.sinceDecided = 0
  race.decidedAt = race.t
  race.closeFor = 0
}

function afterStep(race: Race, dt: number, random: () => number) {
  const running = race.marbles.filter((m) => !m.done)

  // 오래 멈춘 구슬은 살짝 쳐서 다시 굴린다
  for (const m of running) {
    if (Math.hypot(m.vx, m.vy) < 30) {
      m.still += dt
      if (m.still > 1.2) {
        m.vx += (random() < 0.5 ? -1 : 1) * 260
        m.vy -= 220
        m.still = 0
      }
    } else {
      m.still = 0
    }
  }

  if (race.phase === "racing") {
    if (race.criterion === "first" && race.finished.length >= 1) {
      decide(race, race.finished[0], race.finished[0])
    } else if (race.criterion === "last" && running.length <= 1) {
      const winner = running.length === 1 ? running[0].id : race.finished[race.finished.length - 1]
      const focus = running.length === 1 ? race.finished[race.finished.length - 1] : winner
      decide(race, winner, focus)
    } else if (race.t > TIME_LIMIT) {
      const r = ranking(race)
      const id = race.criterion === "first" ? r[0].id : r[r.length - 1].id
      decide(race, id, id)
    }
  } else if (race.phase === "decided") {
    race.sinceDecided += dt
    if (race.sinceDecided > DECIDED_HOLD) race.phase = "finished"
  }

  // 결승 직전 클로즈업 + 슬로모션
  let target: Marble | null = null
  if (race.phase === "racing") {
    let focus: Marble | null = null
    if (race.criterion === "first" && race.finished.length === 0 && running.length) {
      focus = running.reduce((a, b) => (b.y > a.y ? b : a))
    } else if (race.criterion === "last" && running.length === 2) {
      focus = running[0].y > running[1].y ? running[0] : running[1]
    }
    if (focus && focus.y > race.map.finishY - CLOSEUP_RANGE) target = focus
  } else if (race.phase === "decided" && race.sinceDecided < DECIDED_CLOSEUP && race.decidedFocus !== null) {
    target = race.marbles[race.decidedFocus]
  }
  race.closeFor = target ? race.closeFor + dt : 0
  race.closeup = target !== null && race.closeFor < CLOSEUP_MAX
  race.closeupTarget = race.closeup && target ? target.id : null
}
