// 캔버스 그리기: 구슬 레일 장난감 느낌(평면 색, 빛번짐 없음). 색은 테마에서 온다

import { cameraTransform, type Camera } from "./camera"
import { MARBLE_RADIUS, type Race } from "./engine"
import { shutterEnds, sliderState, windOn, type MarbleMap } from "./map"
import type { BoardTheme } from "./themes"

type BoardOptions = {
  viewW: number
  viewH: number
  /** 캔버스 픽셀 / 판 좌표(화면 배율 × 기기 픽셀 비율) */
  dpr: number
  candidate: number
  font: string
  theme: BoardTheme
}

export function drawBoard(ctx: CanvasRenderingContext2D, race: Race, cam: Camera, o: BoardOptions) {
  const { map } = race
  const C = o.theme
  const { scale, tx, ty } = cameraTransform(cam, o.viewW, o.viewH)
  ctx.setTransform(o.dpr, 0, 0, o.dpr, 0, 0)
  ctx.fillStyle = C.board
  ctx.fillRect(0, 0, o.viewW, o.viewH)
  ctx.setTransform(o.dpr * scale, 0, 0, o.dpr * scale, o.dpr * tx, o.dpr * ty)

  // 화면에 보이는 세로 범위만 그린다
  const top = -ty / scale - 60
  const bottom = (o.viewH - ty) / scale + 60
  const visible = (y: number) => y > top && y < bottom

  drawPattern(ctx, C, map.width, Math.max(0, top), Math.min(map.height, bottom))
  ctx.lineCap = "round"

  for (const d of map.dividers) {
    if (!visible(d.y)) continue
    ctx.strokeStyle = C.divider
    ctx.lineWidth = 1
    ctx.setLineDash([4, 4])
    ctx.beginPath()
    ctx.moveTo(0, d.y)
    ctx.lineTo(map.width, d.y)
    ctx.stroke()
    ctx.setLineDash([])
    ctx.fillStyle = C.label
    ctx.font = `700 12px ${o.font}`
    ctx.textBaseline = "top"
    ctx.fillText(d.label, 12, d.y + 6)
  }

  for (const p of map.pegs) {
    if (!visible(p.y)) continue
    circle(ctx, p.x, p.y + 1.5, p.r, C.shadow)
    circle(ctx, p.x, p.y, p.r, C.peg)
    circle(ctx, p.x - p.r * 0.3, p.y - p.r * 0.3, p.r * 0.35, "rgba(255,255,255,.25)")
  }

  for (const s of map.segs) {
    if (!visible(s.y1) && !visible(s.y2)) continue
    rail(ctx, s.x1, s.y1, s.x2, s.y2, 8, C.rail, C.shadow)
  }

  for (const sp of map.spinners) {
    if (!visible(sp.y)) continue
    const a = sp.a0 + sp.w * race.t
    const ex = Math.cos(a) * sp.L
    const ey = Math.sin(a) * sp.L
    rail(ctx, sp.x - ex, sp.y - ey, sp.x + ex, sp.y + ey, 10, C.paddle, C.shadow)
    circle(ctx, sp.x, sp.y, 7, C.hub)
  }

  map.bumpers.forEach((b, i) => {
    if (!visible(b.y)) return
    const lit = race.t < race.bumperLitUntil[i]
    const r = b.r * (lit ? 0.88 : 1)
    circle(ctx, b.x, b.y + 2, r, C.shadow)
    circle(ctx, b.x, b.y, r, C.bumperFace)
    ctx.strokeStyle = lit ? C.paddle : C.rubber
    ctx.lineWidth = 5
    ctx.beginPath()
    ctx.arc(b.x, b.y, r - 2.5, 0, Math.PI * 2)
    ctx.stroke()
  })

  for (const w of map.winds) {
    if (!visible(w.y1) && !visible(w.y2)) continue
    const on = windOn(w, race.t)
    if (on) {
      ctx.fillStyle = C.air
      ctx.fillRect(w.x1, w.y1, w.x2 - w.x1, w.y2 - w.y1)
      ctx.strokeStyle = C.airLine
      ctx.lineWidth = 2
      const span = w.y2 - w.y1
      for (let i = 0; i < 3; i++) {
        const x = w.x1 + ((i + 1) * (w.x2 - w.x1)) / 4
        const y = w.y2 - ((race.t * 260 + i * 37) % span)
        ctx.beginPath()
        ctx.moveTo(x, Math.min(w.y2, y + 22))
        ctx.lineTo(x, y)
        ctx.moveTo(x - 4, y + 5)
        ctx.lineTo(x, y)
        ctx.lineTo(x + 4, y + 5)
        ctx.stroke()
      }
    }
    // 바닥의 송풍구
    ctx.fillStyle = C.rubber
    for (let x = w.x1 + 2; x < w.x2 - 4; x += 9) ctx.fillRect(x, w.y2 - 3, 5, 6)
  }

  map.warps.forEach((w, i) => {
    if (!visible(w.y)) return
    const lit = race.t < race.warpLitUntil[i]
    circle(ctx, w.x, w.y, w.r + 3, lit ? C.paddle : C.holeRim)
    circle(ctx, w.x, w.y, w.r, C.hole)
    circle(ctx, w.x + 3, w.y + 3, w.r * 0.55, "rgba(0,0,0,.35)")
  })

  for (const s of map.shutters) {
    if (!visible(s.y)) continue
    const { x1, x2 } = shutterEnds(s, race.t)
    // 벽 쪽 상자
    ctx.fillStyle = C.rubber
    ctx.fillRect(s.fromLeft ? s.left - 6 : s.right - 4, s.y - 9, 10, 18)
    if (x2 - x1 > 2) {
      ctx.lineCap = "butt"
      ctx.lineWidth = 8
      ctx.strokeStyle = C.shutter[0]
      ctx.beginPath()
      ctx.moveTo(x1, s.y)
      ctx.lineTo(x2, s.y)
      ctx.stroke()
      ctx.strokeStyle = C.shutter[1]
      ctx.setLineDash([8, 8])
      ctx.stroke()
      ctx.setLineDash([])
      ctx.lineCap = "round"
    }
  }

  for (const s of map.sliders) {
    if (!visible(s.y)) continue
    const { x } = sliderState(s, race.t)
    rail(ctx, x - s.half, s.y, x + s.half, s.y, 10, C.slider, C.shadow)
  }

  // 출발 게이트: 출발하면 양쪽으로 열린다
  const open = race.phase === "ready" ? 0 : Math.min(1, race.t / 0.3)
  if (open < 1 && visible(map.gateY)) {
    const half = map.width / 2
    rail(ctx, -open * half, map.gateY, half - open * half - 4, map.gateY, 8, C.rail, C.shadow)
    rail(ctx, half + open * half + 4, map.gateY, map.width + open * half, map.gateY, 8, C.rail, C.shadow)
  }

  if (visible(map.finishY)) drawFinish(ctx, map, o.font, C)

  const R = MARBLE_RADIUS
  for (const m of race.marbles) {
    if (!visible(m.y)) continue
    circle(ctx, m.x, m.y + 2, R, "rgba(0,0,0,.28)")
    ctx.save()
    ctx.beginPath()
    ctx.arc(m.x, m.y, R, 0, Math.PI * 2)
    ctx.clip()
    ctx.fillStyle = m.color
    ctx.fill()
    ctx.fillStyle = "rgba(0,0,0,.16)"
    ctx.fill()
    circle(ctx, m.x - 3, m.y - 4, R, m.color)
    ctx.restore()
    circle(ctx, m.x - 3, m.y - 4, 3, "rgba(255,255,255,.8)")
    if (m.id === o.candidate) {
      ctx.strokeStyle = C.ink
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(m.x, m.y, R + 3, 0, Math.PI * 2)
      ctx.stroke()
    }
  }

  // 이름표는 구슬 위에 따로 그려 가려지지 않게 한다
  ctx.font = `700 11px ${o.font}`
  ctx.textBaseline = "middle"
  ctx.textAlign = "center"
  for (const m of race.marbles) {
    if (!visible(m.y)) continue
    const cand = m.id === o.candidate
    const w = ctx.measureText(m.name).width + 10
    const x = m.x - w / 2
    const y = m.y - R - 21
    ctx.fillStyle = cand ? C.candidateTag.bg : C.tag.bg
    roundRect(ctx, x, y, w, 16, 3)
    ctx.fill()
    ctx.strokeStyle = C.tag.border
    ctx.lineWidth = 1
    ctx.stroke()
    ctx.fillStyle = cand ? C.candidateTag.fg : C.tag.fg
    ctx.fillText(m.name, m.x, y + 8.5)
  }
  ctx.textAlign = "start"
}

function drawPattern(ctx: CanvasRenderingContext2D, C: BoardTheme, width: number, top: number, bottom: number) {
  const p = C.pattern
  if (p.kind === "none") return
  ctx.lineWidth = 1
  ctx.strokeStyle = p.color
  ctx.beginPath()
  for (let y = Math.ceil(top / p.gap) * p.gap; y < bottom; y += p.gap) {
    ctx.moveTo(0, y)
    ctx.lineTo(width, y)
  }
  if (p.kind === "grid") {
    for (let x = p.gap; x < width; x += p.gap) {
      ctx.moveTo(x, top)
      ctx.lineTo(x, bottom)
    }
  }
  ctx.stroke()
  if (p.kind === "lines" && p.margin) {
    ctx.strokeStyle = p.margin
    ctx.beginPath()
    ctx.moveTo(44, top)
    ctx.lineTo(44, bottom)
    ctx.stroke()
  }
}

function drawFinish(ctx: CanvasRenderingContext2D, map: MarbleMap, font: string, C: BoardTheme) {
  const x0 = map.finishLeft + 4
  const x1 = map.finishRight - 4
  const s = 5
  for (let x = x0, i = 0; x < x1; x += s, i++) {
    for (let r = 0; r < 2; r++) {
      ctx.fillStyle = C.finish[(i + r) % 2]
      ctx.fillRect(x, map.finishY - s + r * s, Math.min(s, x1 - x), s)
    }
  }
  ctx.fillStyle = C.ink
  ctx.font = `800 13px ${font}`
  ctx.textBaseline = "middle"
  ctx.fillText("결승", map.finishRight + 10, map.finishY)
}

/** 미니맵의 고정된 부분(장애물)을 한 번만 그려 둔다. maxW × maxH 안에 맞춘다 */
export function renderMinimapBase(map: MarbleMap, maxW: number, maxH: number, dpr: number, C: BoardTheme) {
  const k = Math.min(maxH / map.height, maxW / map.width)
  const width = Math.round(map.width * k)
  const height = Math.round(map.height * k)
  const canvas = document.createElement("canvas")
  canvas.width = Math.round(width * dpr)
  canvas.height = Math.round(height * dpr)
  const ctx = canvas.getContext("2d")!
  ctx.scale(dpr, dpr)
  ctx.fillStyle = C.board
  ctx.fillRect(0, 0, width, height)
  ctx.lineCap = "round"
  for (const s of map.segs) {
    ctx.strokeStyle = C.rail
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(s.x1 * k, s.y1 * k)
    ctx.lineTo(s.x2 * k, s.y2 * k)
    ctx.stroke()
  }
  for (const p of map.pegs) circle(ctx, p.x * k, p.y * k, 1, C.pegDot)
  for (const b of map.bumpers) circle(ctx, b.x * k, b.y * k, Math.max(2, b.r * k), C.rubber)
  for (const sp of map.spinners) circle(ctx, sp.x * k, sp.y * k, 2.5, C.paddle)
  ctx.fillStyle = C.ink
  for (const s of map.shutters) {
    ctx.fillStyle = C.paddle
    ctx.fillRect(s.left * k, s.y * k - 1, (s.right - s.left) * k, 2)
  }
  for (const s of map.sliders) {
    ctx.fillStyle = C.slider
    ctx.fillRect((s.cx - s.half) * k, s.y * k - 1, s.half * 2 * k, 2)
  }
  for (const w of map.winds) {
    ctx.fillStyle = C.airLine
    ctx.fillRect(w.x1 * k, w.y1 * k, (w.x2 - w.x1) * k, (w.y2 - w.y1) * k)
  }
  for (const w of map.warps) circle(ctx, w.x * k, w.y * k, 2.5, C.hole)
  ctx.fillStyle = C.ink
  ctx.fillRect(map.finishLeft * k, map.finishY * k - 1, (map.finishRight - map.finishLeft) * k, 2)
  return { canvas, width, height, k }
}

export function drawMinimap(
  ctx: CanvasRenderingContext2D,
  base: ReturnType<typeof renderMinimapBase>,
  race: Race,
  cam: Camera,
  view: { viewW: number; viewH: number; dpr: number; theme: BoardTheme },
) {
  const C = view.theme
  const { k, width, height } = base
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0)
  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(base.canvas, 0, 0, width, height)
  const hw = view.viewW / (2 * cam.zoom)
  const hh = view.viewH / (2 * cam.zoom)
  ctx.strokeStyle = C.ink
  ctx.lineWidth = 1.5
  ctx.strokeRect((cam.x - hw) * k, (cam.y - hh) * k, 2 * hw * k, 2 * hh * k)
  for (const m of race.marbles) {
    circle(ctx, m.x * k, Math.min(m.y, race.map.height) * k, 3.5, m.color)
    ctx.strokeStyle = C.shadow
    ctx.lineWidth = 1
    ctx.stroke()
  }
}

function circle(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string) {
  ctx.beginPath()
  ctx.arc(x, y, r, 0, Math.PI * 2)
  ctx.fillStyle = fill
  ctx.fill()
}

function rail(ctx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, width: number, color: string, shadow: string) {
  ctx.lineWidth = width
  ctx.strokeStyle = shadow
  ctx.beginPath()
  ctx.moveTo(x1, y1 + 2)
  ctx.lineTo(x2, y2 + 2)
  ctx.stroke()
  ctx.strokeStyle = color
  ctx.beginPath()
  ctx.moveTo(x1, y1)
  ctx.lineTo(x2, y2)
  ctx.stroke()
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
}
