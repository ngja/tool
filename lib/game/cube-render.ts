// 큐브 더미를 캔버스에 그린다. 세로축으로 angle 만큼 돌린 모습을 위에서 비스듬히 내려다본 정사영.
// 같은 크기의 격자 큐브는 중심의 깊이 순으로 뒤에서부터 칠하면 겹침이 맞게 그려진다.

import { CAMERA_ELEVATION, pileMaxHeight, type CubePile } from "./cube-count"

export type CubeColors = {
  /** 큐브 면의 기본색(r, g, b). 면 방향에 따라 밝기만 바뀐다 */
  face: [number, number, number]
  edge: string
  floor: string
  floorLine: string
}

export const DEFAULT_CUBE_COLORS: CubeColors = {
  face: [236, 240, 247],
  edge: "rgba(15, 23, 42, 0.92)",
  floor: "rgba(148, 163, 184, 0.10)",
  floorLine: "rgba(148, 163, 184, 0.16)",
}

type Vec3 = [number, number, number]

type FaceDef = { normal: Vec3; corners: Vec3[] }

const FACES: FaceDef[] = [
  { normal: [0, 1, 0], corners: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]] },
  { normal: [1, 0, 0], corners: [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]] },
  { normal: [-1, 0, 0], corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { normal: [0, 0, 1], corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { normal: [0, 0, -1], corners: [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]] },
]

// 화면 기준 조명(왼쪽 위 앞): 돌아가도 윗면이 가장 밝고 옆면은 방향에 따라 밝기가 바뀐다
const LIGHT: Vec3 = (() => {
  const v: Vec3 = [-0.45, 0.75, 0.5]
  const l = Math.hypot(...v)
  return [v[0] / l, v[1] / l, v[2] / l]
})()

export type DrawOptions = {
  /** CSS 픽셀 크기. ctx 는 devicePixelRatio 만큼 이미 늘려 둔 상태여야 한다 */
  width: number
  height: number
  /** 세로축 회전 각도(라디안) */
  angle: number
  colors?: CubeColors
  elevation?: number
}

export function drawPile(ctx: CanvasRenderingContext2D, pile: CubePile, opts: DrawOptions) {
  const { width, height, angle } = opts
  const colors = opts.colors ?? DEFAULT_CUBE_COLORS
  const el = opts.elevation ?? CAMERA_ELEVATION
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  const ce = Math.cos(el)
  const se = Math.sin(el)
  const top = Math.max(1, pileMaxHeight(pile))

  // 돌아가는 동안 크기가 출렁이지 않도록 회전 각도와 무관한 외접원 기준으로 맞춘다
  const r = Math.hypot(pile.width, pile.depth) / 2 + 0.4
  const spanX = 2 * r
  const spanY = top * ce + 2 * r * se
  const scale = Math.min((width * 0.88) / spanX, (height * 0.86) / spanY)
  const midY = (top * ce) / 2
  const ox = pile.width / 2
  const oz = pile.depth / 2

  const project = (x: number, y: number, z: number): [number, number] => {
    const wx = x - ox
    const wz = z - oz
    const xr = wx * cos - wz * sin
    const zr = wx * sin + wz * cos
    return [width / 2 + xr * scale, height / 2 - (y * ce - zr * se - midY) * scale]
  }
  const depthOf = (x: number, y: number, z: number) => {
    const wx = x - ox
    const wz = z - oz
    return y * se + (wx * sin + wz * cos) * ce
  }

  const heightAt = (x: number, z: number) =>
    x < 0 || z < 0 || x >= pile.width || z >= pile.depth ? 0 : pile.heights[z][x]

  ctx.clearRect(0, 0, width, height)
  ctx.lineJoin = "round"
  ctx.lineCap = "round"

  // 바닥 판: 칸이 보이게 옅은 격자
  const pad = 0.35
  const floor = [
    project(-pad, 0, -pad),
    project(pile.width + pad, 0, -pad),
    project(pile.width + pad, 0, pile.depth + pad),
    project(-pad, 0, pile.depth + pad),
  ]
  ctx.beginPath()
  floor.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)))
  ctx.closePath()
  ctx.fillStyle = colors.floor
  ctx.fill()
  ctx.strokeStyle = colors.floorLine
  ctx.lineWidth = Math.max(1, scale * 0.012)
  ctx.beginPath()
  for (let x = 0; x <= pile.width; x++) {
    const [ax, ay] = project(x, 0, 0)
    const [bx, by] = project(x, 0, pile.depth)
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
  }
  for (let z = 0; z <= pile.depth; z++) {
    const [ax, ay] = project(0, 0, z)
    const [bx, by] = project(pile.width, 0, z)
    ctx.moveTo(ax, ay)
    ctx.lineTo(bx, by)
  }
  ctx.stroke()

  // 면마다 카메라를 향하는지, 화면 조명에 얼마나 밝은지 미리 계산
  const faceInfo = FACES.map(({ normal: [nx, ny, nz] }) => {
    const rx = nx * cos - nz * sin
    const rz = nx * sin + nz * cos
    const toward = ny * se + rz * ce
    const up = ny * ce - rz * se
    const light = Math.max(0, rx * LIGHT[0] + up * LIGHT[1] + toward * LIGHT[2])
    const k = 0.42 + 0.58 * light
    const [cr, cg, cb] = colors.face
    return { visible: toward > 1e-6, fill: `rgb(${Math.round(cr * k)}, ${Math.round(cg * k)}, ${Math.round(cb * k)})` }
  })

  const cubes: { x: number; y: number; z: number; d: number }[] = []
  for (let z = 0; z < pile.depth; z++) {
    for (let x = 0; x < pile.width; x++) {
      const h = pile.heights[z][x]
      for (let y = 0; y < h; y++) cubes.push({ x, y, z, d: depthOf(x + 0.5, y + 0.5, z + 0.5) })
    }
  }
  cubes.sort((a, b) => a.d - b.d)

  ctx.strokeStyle = colors.edge
  ctx.lineWidth = Math.max(1.2, scale * 0.035)
  for (const { x, y, z } of cubes) {
    const h = pile.heights[z][x]
    FACES.forEach((face, i) => {
      if (!faceInfo[i].visible) return
      const [nx, ny, nz] = face.normal
      // 다른 큐브에 맞닿아 가려진 면은 건너뛴다
      if (ny === 1 ? y < h - 1 : heightAt(x + nx, z + nz) > y) return
      ctx.beginPath()
      face.corners.forEach(([cx, cy, cz], j) => {
        const [px, py] = project(x + cx, y + cy, z + cz)
        if (j) ctx.lineTo(px, py)
        else ctx.moveTo(px, py)
      })
      ctx.closePath()
      ctx.fillStyle = faceInfo[i].fill
      ctx.fill()
      ctx.stroke()
    })
  }
}
