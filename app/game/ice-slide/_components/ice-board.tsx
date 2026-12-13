"use client"

// 얼음판 대소동 보드 SVG: 빙판 칸, 벽, 가운데 이글루, 목표, 동물(미끄러지는 애니메이션), 경로 재생
import { useEffect, useId, useMemo, useState, type KeyboardEvent } from "react"
import { cn } from "@/lib/utils"
import { CENTER, SIZE, WALL, type Board, type Positions, type Target } from "@/lib/game/ice-slide"
import { ANIMAL_NAMES, continuesMove, engineBoard, isSingleSlide, samePositions, stepFrames, type MotionFrame } from "@/lib/game/ice-slide-online"
import type { IceBoard, IceDemoMove } from "@/lib/game/party/types"
import { AnimalShape, ICE_COLORS, ICE_INK, TargetShape } from "./animals"
import { BoardTiles } from "./tiles"

/** 한 칸 = 10 단위 */
const U = 10
const W = SIZE * U
/** 재생에서 이동과 이동 사이 간격(ms) */
export const REPLAY_MS = 700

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

/** 화면용 engineBoard(벽·목표·지금 라운드 타일). 폴링마다 board 가 새 객체여도 벽·목표·타일이 그대로면 같은 보드를 돌려준다 */
export function useEngineBoard(board: IceBoard): Board | null {
  const tiles = board.round?.tiles
  // eslint-disable-next-line react-hooks/exhaustive-deps -- board 전체가 아니라 보드를 이루는 값이 바뀔 때만 새로 만든다
  return useMemo(() => engineBoard(board), [board.walls, board.targets, tiles])
}

/** 화면 시간(ms): 이동 하나가 한 구간이면 0.3초(타일 없는 라운드와 같다), 경사판·굴로 여러 구간이면 구간마다 0.2초 */
const SLIDE_MS = 300
const SEGMENT_MS = 200

/** frames[i] 를 그리는 방식: 직선 미끄러짐, 굴 출구로 순간이동, 설명되지 않는 변화는 바로 옮김(벽을 뚫고 대각선으로 미끄러지지 않게) */
type FrameMode = "slide" | "teleport" | "jump"

function frameMode(frames: MotionFrame[], i: number): FrameMode {
  if (i <= 0) return "jump"
  if (frames[i].teleport) return "teleport"
  return isSingleSlide(frames[i - 1].positions, frames[i].positions) ? "slide" : "jump"
}

/** frames[i] 미끄러짐 시간: 앞뒤로 같은 이동이 이어지면 구간 시간 */
function slideMs(board: Board, frames: MotionFrame[], i: number): number {
  return continuesMove(board, frames, i) || continuesMove(board, frames, i + 1) ? SEGMENT_MS : SLIDE_MS
}

/** 재생에서 frames[i] 를 보여 주기까지 기다리는 시간: 같은 이동 안이면 구간 시간, 새 이동이면 REPLAY_MS */
function replayDelay(board: Board, frames: MotionFrame[], i: number): number {
  return continuesMove(board, frames, i) ? SEGMENT_MS : REPLAY_MS
}

/** 재생 전체 시간(첫 프레임부터 마지막 프레임이 보일 때까지) */
export function replayDurationMs(board: Board, frames: MotionFrame[]): number {
  let ms = 0
  for (let i = 1; i < frames.length; i++) ms += replayDelay(board, frames, i)
  return ms
}

/** 재생 중 지금 이동의 자취: 이동 첫 칸부터 지금 칸까지의 꺾은선들(굴을 지나면 끊는다) */
function trailOf(board: Board, frames: MotionFrame[], i: number): { animal: number; lines: number[][] } | null {
  if (i < 1) return null
  const animal = frames[i].positions.findIndex((c, a) => c !== frames[i - 1].positions[a])
  if (animal < 0) return null
  let s = i
  while (continuesMove(board, frames, s)) s--
  const lines: number[][] = []
  let line = [frames[s - 1].positions[animal]]
  for (let k = s; k <= i; k++) {
    const cell = frames[k].positions[animal]
    if (frames[k].teleport) {
      lines.push(line)
      line = [cell]
    } else line.push(cell)
  }
  lines.push(line)
  return { animal, lines: lines.filter((l) => l.length > 1) }
}

/** 화면에 그리는 위치 흐름: frames[step] 이 보이는 프레임, 마지막 프레임 = target. fromReplay 면 재생 프레임 배열 그대로 */
type Motion = { target: Positions; frames: MotionFrame[]; step: number; fromReplay: boolean }

/**
 * 얼음판 보드. 위치가 바뀌면 동물이 0.3초 동안 미끄러진다.
 * 한 번에 이동이 여럿 반영되면 moves(지금 시연의 이동 기록)로 한 이동씩 차례로 미끄러뜨리고,
 * 경사판에서 꺾이거나 굴을 지나는 이동은 지나는 칸마다 한 구간씩(0.2초) 미끄러지며 굴에서는 입구에서 작아졌다가 출구에서 나타난다.
 * 기록으로 설명되지 않는 큰 변화(실패로 원위치, 재생 시작·끝 등)는 벽을 뚫고 미끄러지지 않게 바로 옮긴다.
 * replay 가 있으면 첫 프레임부터 차례로(이동 사이 0.7초) 보여 주고 마지막 프레임에서 멈춘다(그동안 positions 는 무시).
 * board.tiles 의 특수 타일을 빙판 위, 동물 아래에 그린다. onCellAnimal 이 있으면 동물을 누를 수 있다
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
  replay?: MotionFrame[] | null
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

  // 다음 재생 프레임까지 기다릴 시간(숫자라 보드 객체가 새로 만들어져도 타이머가 다시 시작되지 않는다)
  const replayWait = replay && frame < replay.length - 1 ? replayDelay(board, replay, frame + 1) : 0
  useEffect(() => {
    if (!replay || frame >= replay.length - 1) return
    const id = setTimeout(() => setFrame(frame + 1), replayWait)
    return () => clearTimeout(id)
  }, [replay, frame, replayWait])

  const replaying = !!replay && replay.length > 0
  // 새 재생이 막 온 렌더에서는 frame 이 아직 앞 재생의 값이다
  const frameNow = replaying && source === replay ? Math.min(frame, replay.length - 1) : 0
  const wanted = replaying ? replay[frameNow].positions : positions

  // 화면에 그릴 위치: wanted 가 바뀌면 지금 보이는 위치에서 한 구간씩 거쳐 가거나(frames), 한 번에 미끄러지거나, 바로 옮긴다
  const [motion, setMotion] = useState<Motion>(() => ({ target: wanted, frames: [{ positions: wanted, teleport: false }], step: 0, fromReplay: false }))
  if (!samePositions(motion.target, wanted)) {
    if (replaying) {
      setMotion({ target: wanted, frames: replay, step: frameNow, fromReplay: true })
    } else {
      const current = motion.frames[motion.step].positions
      const steps = stepFrames(board, current, wanted, moves ?? []) ?? [{ positions: wanted, teleport: false }]
      setMotion({ target: wanted, frames: [{ positions: current, teleport: false }, ...steps], step: 1, fromReplay: false })
    }
  }
  // 지금 구간이 끝나면 다음 구간으로. 새 위치가 오면(frames 가 바뀌면) 남은 구간은 버린다
  const stepWait = slideMs(board, motion.frames, motion.step)
  useEffect(() => {
    if (motion.fromReplay || motion.step >= motion.frames.length - 1) return
    const frames = motion.frames
    const id = setTimeout(() => setMotion((m) => (m.frames === frames ? { ...m, step: m.step + 1 } : m)), stepWait)
    return () => clearTimeout(id)
  }, [motion, stepWait])

  const { frames, step } = motion
  const shown = frames[step].positions
  const mode = frameMode(frames, step)
  const moving = step > 0 ? shown.findIndex((c, a) => c !== frames[step - 1].positions[a]) : -1
  const duration = stepWait
  // 같은 이동이 다음 구간으로 이어지면 등속으로, 이동의 마지막 구간이면 감속하며 멈춘다
  const linear = continuesMove(board, frames, step + 1)
  // 굴 입구로 들어가는 구간이면 미끄러지는 끝에 작아진다(다음 프레임이 출구로 순간이동)
  const sinking = mode === "slide" && !!frames[step + 1]?.teleport ? moving : -1
  const trail = replaying && frameNow > 0 ? trailOf(board, replay, frameNow) : null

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
      {/* 굴: 입구 구간 끝에 작아지고(0.09초 뒤 0.11초) 출구에서 다시 커진다. 동작 줄이기 설정이면 없음 */}
      <style>{`@media (prefers-reduced-motion: no-preference) {
  .ice-sink { animation: ice-sink 110ms ease-in 90ms both }
  .ice-pop { animation: ice-pop 220ms ease-out both }
}
@keyframes ice-sink { to { transform: scale(0.2); opacity: 0.3 } }
@keyframes ice-pop { from { transform: scale(0.2); opacity: 0.3 } }`}</style>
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

      {/* 특수 타일: 빙판·목표 위, 벽·동물 아래 */}
      {board.tiles && <BoardTiles tiles={board.tiles} unit={U} at={(cell) => [cx(cell), cy(cell)]} />}

      {/* 벽 */}
      <path d={wallSegments(board.walls)} stroke={ICE_INK} strokeWidth={1.3} strokeLinecap="square" fill="none" />
      <rect width={W} height={W} fill="none" stroke={ICE_INK} strokeWidth={2} rx={0.5} />

      {/* 재생 중 지금 이동의 자취(경사판에서 꺾이면 꺾은선, 굴을 지나면 끊김) */}
      {trail?.lines.map((line, i) => (
        <polyline
          key={i}
          points={line.map((c) => `${cx(c) + U / 2},${cy(c) + U / 2}`).join(" ")}
          fill="none"
          stroke={ICE_COLORS[trail.animal]}
          strokeWidth={1.4}
          strokeDasharray="1.6 1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          opacity={0.8}
        />
      ))}

      {/* 동물: 직선 구간은 transform 이 미끄러지고(구간이 이어지면 등속), 굴 출구·설명되지 않는 변화는 바로 옮긴다 */}
      {shown.map((cell, a) => {
        const clickable = !!onCellAnimal
        const isSelected = selected === a
        return (
          <g
            key={a}
            className={cn(
              mode === "slide" && "transition-transform motion-reduce:transition-none",
              mode === "slide" && (duration === SEGMENT_MS ? "duration-200" : "duration-300"),
              mode === "slide" && (linear ? "ease-linear" : "ease-out"),
            )}
            style={{ transform: `translate(${cx(cell)}px, ${cy(cell)}px)` }}
          >
            <g
              role={clickable ? "button" : undefined}
              tabIndex={clickable ? 0 : undefined}
              aria-label={clickable ? `${ANIMAL_NAMES[a]} 고르기` : ANIMAL_NAMES[a]}
              aria-pressed={clickable ? isSelected : undefined}
              onClick={clickable ? () => onCellAnimal(a) : undefined}
              onKeyDown={clickable ? onKey(a) : undefined}
              className={cn(clickable && "cursor-pointer outline-none [&:focus-visible_.focus-ring]:opacity-100")}
            >
              <g
                className={cn(a === sinking && "ice-sink", mode === "teleport" && a === moving && "ice-pop")}
                style={{ transformBox: "fill-box", transformOrigin: "center" }}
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
          </g>
        )
      })}
    </svg>
  )
}
