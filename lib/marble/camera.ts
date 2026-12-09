// 카메라: 평소엔 선두(또는 꼴찌)를 따라가고, 클로즈업 중에는 그 구슬로 확대한다

import { CLOSEUP_ZOOM, type CameraMode, type Race } from "./engine"

/** (x, y) 는 화면 가운데에 오는 판 위의 좌표 */
export type Camera = { x: number; y: number; zoom: number }

export function createCamera(race: Race, viewW: number, viewH: number): Camera {
  return clampCamera({ x: race.map.width / 2, y: 0, zoom: 1 }, race, viewW, viewH)
}

export function updateCamera(cam: Camera, race: Race, mode: CameraMode, viewW: number, viewH: number, dt: number) {
  let fx = race.map.width / 2
  let fy: number
  let zoom = 1
  const target = race.closeupTarget !== null ? race.marbles[race.closeupTarget] : null
  if (target) {
    fx = target.x
    fy = target.y + 30
    zoom = CLOSEUP_ZOOM
  } else {
    const running = race.marbles.filter((m) => !m.done)
    let ty: number
    if (race.phase === "ready") ty = 0
    else if (race.phase === "finished" && race.winner !== null) ty = race.marbles[race.winner].y
    else if (running.length) {
      const ys = running.map((m) => m.y)
      ty = mode === "lead" ? Math.max(...ys) : Math.min(...ys)
    } else ty = race.map.finishY
    fy = ty + 90
  }
  const kz = Math.min(1, dt * 3.5)
  const kp = Math.min(1, dt * 5)
  cam.zoom += (zoom - cam.zoom) * kz
  cam.x += (fx - cam.x) * kp
  cam.y += (fy - cam.y) * kp
  clampCamera(cam, race, viewW, viewH)
}

function clampCamera(cam: Camera, race: Race, viewW: number, viewH: number) {
  const hw = viewW / (2 * cam.zoom)
  const hh = viewH / (2 * cam.zoom)
  cam.x = Math.max(hw, Math.min(race.map.width - hw, cam.x))
  cam.y = Math.max(hh, Math.min(race.map.height - hh, cam.y))
  return cam
}

/** 판 위 좌표 → 화면 좌표 변환에 쓰는 값 */
export function cameraTransform(cam: Camera, viewW: number, viewH: number) {
  return { scale: cam.zoom, tx: viewW / 2 - cam.x * cam.zoom, ty: viewH / 2 - cam.y * cam.zoom }
}
