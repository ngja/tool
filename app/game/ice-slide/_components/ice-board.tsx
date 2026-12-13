"use client"

// 얼음판 대소동 보드 SVG: 빙판 칸, 벽, 가운데 이글루, 목표, 동물(미끄러지는 애니메이션), 경로 재생
import { useEffect, useId, useState, type KeyboardEvent } from "react"
import { cn } from "@/lib/utils"
import { CENTER, SIZE, WALL, type Board, type Positions, type Target } from "@/lib/game/ice-slide"
import { ANIMAL_NAMES, isSingleSlide, samePositions, stepFrames } from "@/lib/game/ice-slide-online"
import type { IceDemoMove } from "@/lib/game/party/types"
import { AnimalShape, ICE_COLORS, ICE_INK, TargetShape } from "./animals"

/** 한 칸 = 10 단위 */
const U = 10
const W = SIZE * U
/** 재생 프레임 간격(ms) */
export const REPLAY_MS = 700
/** 폴링 한 번에 이동이 여럿 들어왔을 때 한 이동씩 보여 주는 간격(ms). 미끄러짐(0.3초)과 같다 */
const STEP_MS = 300

const ICE = "#eaf5fc"
const ICE_ALT = "#e0eff9"
const GRID = "#c3dcec"

const cx = (cell: number) => (cell % SIZE) * U
const cy = (cell: number) => Math.floor(cell / SIZE) * U

const inCenter = (cell: number) => CENTER.includes(cell)

/**
 * 벽 선분: 서로 맞닿은 두 칸에 같은 벽이 기록되므로 오른쪽·아래 벽만 그리고 가장자리는 테두리로 그린다.
 * 가운데 막힌 칸끼리의 벽은 이글루 위에 그리지 않는다
 */
function wallSegments(walls: number[]): string {
  let d = ""
  walls.forEach((w, cell) => {
    const x = cx(cell)
    const y = cy(cell)
    if (w & WALL.right && x + U < W && !(inCenter(cell) && inCenter(cell + 1))) d += `M${x + U} ${y}V${y + U}`
    if (w & WALL.down && y + U < W && !(inCenter(cell) && inCenter(cell + SIZE))) d += `M${x} ${y + U}H${x + U}`
  })
  return d
}

/** 가운데 2×2 이글루: 눈밭 위 반구, 눈벽돌 줄, 입구 */
function Igloo({ uid }: { uid: string }) {
  const x = cx(CENTER[0])
  const y = cy(CENTER[0])
  const m = x + U // 가운데 x
  const r = U - 1.2
  const base = y + 2 * U - 3.2
  const dome = `M${m - r} ${base} A${r} ${r} 0 0 1 ${m + r} ${base} Z`
  const rows = [base - r / 3, base - (2 * r) / 3]
  return (
    <g aria-hidden>
      <rect x={x} y={y} width={2 * U} height={2 * U} fill="#d3e6f3" />
      <clipPath id={`igloo-${uid}`}>
        <path d={dome} />
      </clipPath>
      <path d={dome} fill="#fbfdff" />
      <g clipPath={`url(#igloo-${uid})`} stroke="#a9c8de" strokeWidth={0.45} fill="none">
        <path d={rows.map((ry) => `M${x} ${ry}H${x + 2 * U}`).join("")} />
        <path d={`M${m - 4} ${base}V${rows[0]} M${m + 4} ${base}V${rows[0]} M${m - 6} ${rows[0]}V${rows[1]} M${m} ${rows[0]}V${rows[1]} M${m + 6} ${rows[0]}V${rows[1]} M${m - 2.5} ${rows[1]}V${base - r} M${m + 2.5} ${rows[1]}V${base - r}`} />
      </g>
      <path d={dome} fill="none" stroke={ICE_INK} strokeWidth={0.8} strokeLinejoin="round" />
      <path d={`M${m - 2.4} ${base}V${base - 2.6} A2.4 2.4 0 0 1 ${m + 2.4} ${base - 2.6} V${base} Z`} fill={ICE_INK} />
      <rect x={x + 1.2} y={base} width={2 * U - 2.4} height={1.1} rx={0.55} fill="#b5d1e5" />
    </g>
  )
}

/** 이동한 동물의 이전→다음 칸(재생 중 자취) */
function movedBetween(prev: Positions, next: Positions): { animal: number; from: number; to: number } | null {
  for (let a = 0; a < next.length; a++) if (prev[a] !== next[a]) return { animal: a, from: prev[a], to: next[a] }
  return null
}

/**
 * 얼음판 보드. 위치가 바뀌면 동물이 0.3초 동안 미끄러진다.
 * 한 번에 이동이 여럿 반영되면 moves(지금 시연의 이동 기록)로 한 이동씩 차례로 미끄러뜨리고,
 * 기록으로 설명되지 않는 큰 변화(실패로 원위치, 재생 시작·끝 등)는 벽을 뚫고 미끄러지지 않게 바로 옮긴다.
 * replay 가 있으면 첫 프레임부터 0.7초 간격으로 차례로 보여 주고 마지막 프레임에서 멈춘다(그동안 positions 는 무시).
 * onCellAnimal 이 있으면 동물을 누를 수 있다
 */
export function IceBoardSvg({
  board,
  positions,
  target,
  selected,
  onCellAnimal,
  replay,
  moves,
  className,
}: {
  board: Board
  positions: Positions
  target?: Target | null
  selected?: number | null
  onCellAnimal?: (animal: number) => void
  replay?: Positions[] | null
  moves?: IceDemoMove[] | null
  className?: string
}) {
  const uid = useId().replace(/:/g, "")
  const [frame, setFrame] = useState(0)
  const [source, setSource] = useState(replay)
  // 새 재생이 오면 첫 프레임부터(렌더 중 파생 상태 갱신)
  if (source !== replay) {
    setSource(replay)
    setFrame(0)
  }

  useEffect(() => {
    if (!replay || frame >= replay.length - 1) return
    const id = setTimeout(() => setFrame(frame + 1), REPLAY_MS)
    return () => clearTimeout(id)
  }, [replay, frame])

  const replaying = !!replay && replay.length > 0
  // 새 재생이 막 온 렌더에서는 frame 이 아직 앞 재생의 값이다
  const frameNow = source === replay ? frame : 0
  const wanted = replaying ? replay[Math.min(frameNow, replay.length - 1)] : positions

  // 화면에 그릴 위치: wanted 가 바뀌면 지금 보이는 위치에서 한 이동씩 거쳐 가거나(steps), 한 번에 미끄러지거나, 바로 옮긴다(jump)
  const [motion, setMotion] = useState<{ target: Positions; steps: Positions[] | null; step: number; jump: boolean }>({
    target: wanted,
    steps: null,
    step: 0,
    jump: false,
  })
  if (!samePositions(motion.target, wanted)) {
    const current = motion.steps ? motion.steps[motion.step] : motion.target
    const steps = replaying ? null : (stepFrames(board, current, wanted, moves ?? [])?.map((f) => f.positions) ?? null)
    setMotion({ target: wanted, steps, step: 0, jump: !steps && !isSingleSlide(current, wanted) })
  }
  useEffect(() => {
    if (!motion.steps || motion.step >= motion.steps.length - 1) return
    const id = setTimeout(() => setMotion((m) => (m.steps === motion.steps ? { ...m, step: m.step + 1 } : m)), STEP_MS)
    return () => clearTimeout(id)
  }, [motion.steps, motion.step])
  const shown = motion.steps ? motion.steps[motion.step] : motion.target
  const trail = replaying && frameNow > 0 ? movedBetween(replay[frameNow - 1], replay[frameNow]) : null

  const onKey = (animal: number) => (e: KeyboardEvent) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault()
      onCellAnimal?.(animal)
    }
  }

  return (
    // 동물을 누를 수 있으면 group(img 의 자식은 보조기술에서 버튼으로 보이지 않는다)
    <svg
      viewBox={`-1.5 -1.5 ${W + 3} ${W + 3}`}
      className={cn("block h-auto w-full select-none", className)}
      role={onCellAnimal ? "group" : "img"}
      aria-label="얼음판 보드"
    >
      <defs>
        <pattern id={`ice-${uid}`} width={2 * U} height={2 * U} patternUnits="userSpaceOnUse">
          <rect width={2 * U} height={2 * U} fill={ICE} />
          <rect width={U} height={U} fill={ICE_ALT} />
          <rect x={U} y={U} width={U} height={U} fill={ICE_ALT} />
        </pattern>
        <linearGradient id={`sheen-${uid}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.7" stopColor="#fff" stopOpacity="0.25" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* 빙판과 격자 */}
      <rect width={W} height={W} fill={`url(#ice-${uid})`} />
      <rect width={W} height={W} fill={`url(#sheen-${uid})`} />
      <path
        d={Array.from({ length: SIZE - 1 }, (_, i) => `M${(i + 1) * U} 0V${W}M0 ${(i + 1) * U}H${W}`).join("")}
        stroke={GRID}
        strokeWidth={0.3}
      />

      <Igloo uid={uid} />

      {/* 목표: 지금 목표만 진하게, 나머지는 옅게 */}
      {board.targets.map((t, i) => {
        const current = !!target && target.cell === t.cell
        const tint = t.color === null ? "#a78bfa" : ICE_COLORS[t.color]
        return (
          <g key={i} opacity={target && !current ? 0.4 : 1}>
            <rect x={cx(t.cell) + 0.6} y={cy(t.cell) + 0.6} width={U - 1.2} height={U - 1.2} rx={1.6} fill={tint} fillOpacity={current ? 0.4 : 0.18} />
            {current && (
              <rect
                x={cx(t.cell) + 0.6}
                y={cy(t.cell) + 0.6}
                width={U - 1.2}
                height={U - 1.2}
                rx={1.6}
                fill="none"
                stroke={ICE_INK}
                strokeWidth={0.8}
                className="animate-pulse motion-reduce:animate-none"
              />
            )}
            <g transform={`translate(${cx(t.cell) + 1.9} ${cy(t.cell) + 1.9}) scale(${(U - 3.8) / 100})`}>
              <TargetShape target={t} />
            </g>
          </g>
        )
      })}

      {/* 벽 */}
      <path d={wallSegments(board.walls)} stroke={ICE_INK} strokeWidth={1.3} strokeLinecap="square" fill="none" />
      <rect width={W} height={W} fill="none" stroke={ICE_INK} strokeWidth={2} rx={0.5} />

      {/* 재생 중 방금 움직인 자취 */}
      {trail && (
        <line
          x1={cx(trail.from) + U / 2}
          y1={cy(trail.from) + U / 2}
          x2={cx(trail.to) + U / 2}
          y2={cy(trail.to) + U / 2}
          stroke={ICE_COLORS[trail.animal]}
          strokeWidth={1.4}
          strokeDasharray="1.6 1.6"
          strokeLinecap="round"
          opacity={0.8}
        />
      )}

      {/* 동물: 위치가 바뀌면 transform 이 0.3초 동안 미끄러진다(jump 면 바로) */}
      {shown.map((cell, a) => {
        const clickable = !!onCellAnimal
        const isSelected = selected === a
        return (
          <g
            key={a}
            className={cn(!motion.jump && "transition-transform duration-300 ease-out motion-reduce:transition-none")}
            style={{ transform: `translate(${cx(cell)}px, ${cy(cell)}px)` }}
          >
            <g
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={clickable ? `${ANIMAL_NAMES[a]} 고르기` : ANIMAL_NAMES[a]}
              aria-pressed={clickable ? isSelected : undefined}
              onClick={clickable ? () => onCellAnimal(a) : undefined}
              onKeyDown={clickable ? onKey(a) : undefined}
              className={cn(clickable && "cursor-pointer outline-none [&:focus-visible>.focus-ring]:opacity-100")}
            >
              <rect width={U} height={U} fill="transparent" />
              {isSelected && <circle cx={U / 2} cy={U / 2} r={U / 2 - 0.2} fill="#fff" stroke={ICE_INK} strokeWidth={0.9} />}
              <circle className="focus-ring" opacity={0} cx={U / 2} cy={U / 2} r={U / 2 - 0.2} fill="none" stroke="#38bdf8" strokeWidth={0.9} />
              <ellipse cx={U / 2} cy={U - 0.7} rx={3.4} ry={0.8} fill={ICE_INK} opacity={0.18} />
              <g transform={`translate(0.5 0.3) scale(${(U - 1) / 100})`}>
                <AnimalShape index={a} />
              </g>
            </g>
          </g>
        )
      })}
    </svg>
  )
}
