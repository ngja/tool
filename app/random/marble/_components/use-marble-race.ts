"use client"

import { useCallback, useEffect, useRef, useState, type RefObject } from "react"
import { createCamera, updateCamera, type Camera } from "@/lib/marble/camera"
import { drawBoard, drawMinimap, renderMinimapBase } from "@/lib/marble/draw"
import { advance, candidateId, createRace, ranking, startRace, type CameraMode, type Criterion, type Player, type Race } from "@/lib/marble/engine"
import type { MarbleMap } from "@/lib/marble/map"
import type { BoardTheme } from "@/lib/marble/themes"

export const VIEW_W = 640
export const VIEW_H = 600
export const MINIMAP_W = 72
export const MINIMAP_H = 330

export type Status = "ready" | "countdown" | "racing" | "decided" | "finished"

export type RankRow = {
  id: number
  rank: number
  name: string
  color: string
  note: string
  candidate: boolean
  trend: -1 | 0 | 1
}

export type Snapshot = { rows: RankRow[]; timer: string; section: number }

export type RaceResult = {
  name: string
  color: string
  rank: number
  total: number
  time: string
  lines: string[]
}

export function formatRaceTime(t: number) {
  const m = Math.floor(t / 60)
  return `${String(m).padStart(2, "0")}:${(t % 60).toFixed(2).padStart(5, "0")}`
}

export const isRunning = (s: Status) => s === "countdown" || s === "racing" || s === "decided"

type Options = {
  map: MarbleMap
  players: Player[]
  criterion: Criterion
  cameraMode: CameraMode
  theme: BoardTheme
  boardRef: RefObject<HTMLCanvasElement | null>
  minimapRef: RefObject<HTMLCanvasElement | null>
}

const deviceRatio = () => Math.min(2, window.devicePixelRatio || 1)

export function useMarbleRace({ map, players, criterion, cameraMode, theme, boardRef, minimapRef }: Options) {
  const raceRef = useRef<Race | null>(null)
  const camRef = useRef<Camera | null>(null)
  const baseRef = useRef<ReturnType<typeof renderMinimapBase> | null>(null)
  const rafRef = useRef(0)
  const timersRef = useRef<ReturnType<typeof setTimeout>[]>([])
  const statusRef = useRef<Status>("ready")
  const cameraModeRef = useRef(cameraMode)
  const fontRef = useRef<string | null>(null)
  const themeRef = useRef(theme)
  /** 판 캔버스의 픽셀 / 판 좌표. 화면에 크게 띄우면 커져서 선명하게 그린다 */
  const boardRatioRef = useRef(1)
  const trendRef = useRef<{ prev: Map<number, number>; until: Map<number, number>; dir: Map<number, -1 | 1> }>({
    prev: new Map(),
    until: new Map(),
    dir: new Map(),
  })

  const [status, setStatusState] = useState<Status>("ready")
  const [countdown, setCountdown] = useState<number | null>(null)
  const [closeup, setCloseup] = useState(false)
  const [snapshot, setSnapshot] = useState<Snapshot>({ rows: [], timer: formatRaceTime(0), section: 0 })
  const [result, setResult] = useState<RaceResult | null>(null)

  useEffect(() => {
    cameraModeRef.current = cameraMode
  }, [cameraMode])

  const setStatus = useCallback((s: Status) => {
    statusRef.current = s
    setStatusState(s)
  }, [])

  const draw = useCallback(() => {
    const race = raceRef.current
    const cam = camRef.current
    const board = boardRef.current
    if (!race || !cam || !board) return
    const ctx = board.getContext("2d")
    if (ctx) {
      drawBoard(ctx, race, cam, {
        viewW: VIEW_W,
        viewH: VIEW_H,
        dpr: boardRatioRef.current,
        candidate: candidateId(race),
        font: (fontRef.current ??= getComputedStyle(document.body).fontFamily),
        theme: themeRef.current,
      })
    }
    const mini = minimapRef.current
    const base = baseRef.current
    const mctx = mini?.getContext("2d")
    if (mctx && base) drawMinimap(mctx, base, race, cam, { viewW: VIEW_W, viewH: VIEW_H, dpr: deviceRatio(), theme: themeRef.current })
  }, [boardRef, minimapRef])

  const makeSnapshot = useCallback((now: number): Snapshot => {
    const race = raceRef.current!
    const cam = camRef.current!
    const order = ranking(race)
    const cand = candidateId(race)
    const firstFinish = race.finished.length ? race.marbles[race.finished[0]].finishTime : 0
    const tr = trendRef.current
    const rows = order.map((m, i): RankRow => {
      const prev = tr.prev.get(m.id)
      if (prev !== undefined && prev !== i) {
        tr.dir.set(m.id, prev > i ? 1 : -1)
        tr.until.set(m.id, now + 1000)
      }
      tr.prev.set(m.id, i)
      const note = m.done
        ? i === 0
          ? formatRaceTime(m.finishTime)
          : `+${(m.finishTime - firstFinish).toFixed(2)}s`
        : `${Math.max(0, Math.round((race.map.finishY - m.y) / 10))}m`
      return {
        id: m.id,
        rank: i + 1,
        name: m.name,
        color: m.color,
        note,
        candidate: m.id === cand,
        trend: (tr.until.get(m.id) ?? 0) > now ? tr.dir.get(m.id) ?? 0 : 0,
      }
    })
    const section = race.map.dividers.reduce((acc, d, i) => (cam.y >= d.y ? i : acc), 0)
    return { rows, timer: formatRaceTime(race.t), section }
  }, [])

  const makeResult = useCallback((): RaceResult => {
    const race = raceRef.current!
    const order = ranking(race)
    const winner = race.marbles[race.winner ?? candidateId(race)]
    const rank = order.indexOf(winner) + 1
    const label = race.criterion === "first" ? "1등 당첨" : "꼴등 당첨"
    const rows = makeSnapshot(performance.now()).rows
    return {
      name: winner.name,
      color: winner.color,
      rank,
      total: order.length,
      time: formatRaceTime(race.decidedAt),
      lines: [`구슬 레이스 결과 — ${label}: ${winner.name}`, ...rows.map((r) => `${r.rank}. ${r.name} ${r.note}`)],
    }
  }, [makeSnapshot])

  const stopLoop = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    timersRef.current.forEach(clearTimeout)
    timersRef.current = []
  }, [])

  const buildMinimap = useCallback(() => {
    const dpr = deviceRatio()
    const base = renderMinimapBase(map, MINIMAP_W, MINIMAP_H, dpr, themeRef.current)
    baseRef.current = base
    const mini = minimapRef.current
    if (mini) {
      mini.width = base.width * dpr
      mini.height = base.height * dpr
      mini.style.width = `${base.width}px`
      mini.style.height = `${base.height}px`
    }
  }, [map, minimapRef])

  // 테마는 레이스 도중에도 바로 바꿔 그린다
  useEffect(() => {
    themeRef.current = theme
    buildMinimap()
    draw()
  }, [theme, buildMinimap, draw])

  // 판이 화면에 그려지는 크기에 맞춰 캔버스 해상도를 정한다(크게 보기에서도 선명하게)
  useEffect(() => {
    const board = boardRef.current
    if (!board) return
    const fit = () => {
      const cssW = board.clientWidth || VIEW_W
      const ratio = Math.min(4, (cssW / VIEW_W) * deviceRatio())
      boardRatioRef.current = ratio
      board.width = Math.round(VIEW_W * ratio)
      board.height = Math.round(VIEW_H * ratio)
      draw()
    }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(board)
    return () => ro.disconnect()
  }, [boardRef, draw])

  /** 출발 전 상태로 판을 새로 놓는다 */
  const prepare = useCallback(() => {
    stopLoop()
    const race = createRace(map, players, criterion)
    raceRef.current = race
    camRef.current = createCamera(race, VIEW_W, VIEW_H)
    buildMinimap()
    trendRef.current = { prev: new Map(), until: new Map(), dir: new Map() }
    setCloseup(false)
    setCountdown(null)
    setResult(null)
    setSnapshot(makeSnapshot(performance.now()))
    setStatus("ready")
    draw()
  }, [map, players, criterion, draw, makeSnapshot, setStatus, stopLoop, buildMinimap])

  // 맵·참가자·당첨 기준이 바뀌면 (진행 중이 아닐 때) 판을 다시 놓는다
  useEffect(() => {
    if (isRunning(statusRef.current)) return
    prepare()
  }, [prepare])

  useEffect(() => stopLoop, [stopLoop])

  const start = useCallback(() => {
    if (players.length < 2) return
    prepare()
    setStatus("countdown")
    setCountdown(3)
    const at = (ms: number, fn: () => void) => timersRef.current.push(setTimeout(fn, ms))
    at(800, () => setCountdown(2))
    at(1600, () => setCountdown(1))
    at(2400, () => {
      setCountdown(0)
      const race = raceRef.current!
      startRace(race)
      setStatus("racing")
      let last = performance.now()
      let lastSnap = 0
      let finishedFor = 0
      let wasCloseup = false
      const loop = (now: number) => {
        const dt = Math.min((now - last) / 1000, 1 / 30)
        last = now
        advance(race, dt)
        updateCamera(camRef.current!, race, cameraModeRef.current, VIEW_W, VIEW_H, dt)
        draw()
        if (race.closeup !== wasCloseup) {
          wasCloseup = race.closeup
          setCloseup(race.closeup)
        }
        if (race.phase !== statusRef.current) {
          if (race.phase === "finished") setResult(makeResult())
          setStatus(race.phase as Status)
        }
        if (now - lastSnap > 100) {
          lastSnap = now
          setSnapshot(makeSnapshot(now))
        }
        if (race.phase === "finished") {
          finishedFor += dt
          // 결과가 나온 뒤에도 잠시 구슬이 굴러 내려가는 모습을 보여 주고 멈춘다
          if (finishedFor > 4) return
        }
        rafRef.current = requestAnimationFrame(loop)
      }
      rafRef.current = requestAnimationFrame(loop)
    })
    at(3100, () => setCountdown(null))
  }, [players.length, prepare, draw, makeResult, makeSnapshot, setStatus])

  /** 결과를 닫고 출발 전 상태로 되돌린다(바로 다시 달리지 않는다) */
  const reset = useCallback(() => {
    if (!isRunning(statusRef.current)) prepare()
  }, [prepare])

  return { status, countdown, closeup, snapshot, result, start, reset }
}
