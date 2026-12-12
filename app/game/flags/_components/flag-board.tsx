"use client"

import { useEffect, useState, type ReactNode } from "react"
import { cn } from "@/lib/utils"
import { flagName, flagPhaseAt, REGULAR_ROUNDS, type FlagConfig, type FlagPhase } from "@/lib/game/flag-memory"
import { FlagImage } from "./flag-image"

/** 국기 판. 화면 높이에 맞춰 판 전체가 한눈에 들어오도록 폭을 줄인다 */
export function FlagGrid({
  grid,
  cols,
  rows,
  withNames,
  reserve = "13rem",
  children,
}: {
  grid: string[]
  cols: number
  rows: number
  withNames?: boolean
  /** 판 위아래로 남겨 둘 높이 */
  reserve?: string
  children: (code: string) => ReactNode
}) {
  // 칸 높이 = 폭 × 3/4 (+ 이름 줄). 판 높이가 남은 화면 높이를 넘지 않도록
  const ratio = (cols * 4) / (rows * (withNames ? 4.6 : 3.2))
  return (
    <div
      className="grid w-full gap-2 sm:gap-3"
      style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, maxWidth: `min(100%, calc((100dvh - ${reserve}) * ${ratio}))` }}
    >
      {grid.map((code) => (
        <div key={code} className="min-w-0">
          {children(code)}
          {withNames && (
            <p className="mt-1 truncate text-center text-[11px] text-white/70 sm:text-xs" title={flagName(code)}>
              {flagName(code)}
            </p>
          )}
        </div>
      ))}
    </div>
  )
}

/** 고르기 칸 하나 */
export function PickCell({ code, on, dim, onClick }: { code: string; on: boolean; dim: boolean; onClick?: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "relative block w-full overflow-hidden rounded-md ring-2 transition disabled:cursor-default",
        on ? "ring-amber-400" : "ring-white/10 enabled:hover:ring-white/40",
        !on && dim && "opacity-50",
      )}
      aria-pressed={on}
      aria-label={on ? `${flagName(code)} 선택됨` : "국기"}
    >
      <FlagImage code={code} />
      {on && (
        <span className="absolute inset-0 flex items-center justify-center bg-amber-400/35">
          <svg viewBox="0 0 24 24" className="size-1/2 max-h-10 max-w-10 fill-none stroke-white stroke-[3] drop-shadow" aria-hidden>
            <path d="M5 12l5 5L20 7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </span>
      )}
    </button>
  )
}

/** 공개 칸 하나: 앞서 나온 국기는 초록 테두리, 고른 사람 수(또는 ✓/✗) 배지 */
export function RevealCell({ code, hit, badge, mine }: { code: string; hit: boolean; badge?: string | number | null; mine?: boolean }) {
  return (
    <div className={cn("relative overflow-hidden rounded-md ring-[3px]", hit ? "ring-emerald-400" : mine ? "ring-rose-500" : "opacity-40 ring-transparent")}>
      <FlagImage code={code} />
      {badge !== undefined && badge !== null && badge !== 0 && (
        <span
          className={cn(
            "absolute right-1 top-1 flex size-5 items-center justify-center rounded-full text-[11px] font-bold text-white",
            hit ? "bg-emerald-500" : "bg-rose-500",
          )}
        >
          {badge}
        </span>
      )}
    </div>
  )
}

/** 외우기 장면 하나(3·2·1, 국기, 대기). shown 이 없으면(휴대폰에 국기를 안 보여 주는 방) 진행 상황만 */
export function FlagFrame({
  phase,
  shown,
  config,
  title,
  hiddenHint = "큰 화면의 국기를 외우세요",
}: {
  phase: Exclude<FlagPhase, { kind: "pick" }>
  shown: string[] | null
  config: FlagConfig
  title?: string
  hiddenHint?: string
}) {
  if (phase.kind === "intro")
    return (
      <div className="space-y-2 text-center">
        <p className="text-3xl font-bold">{title}</p>
        <p className="text-white/60">곧 국기가 지나가요</p>
      </div>
    )
  if (phase.kind === "count") return <p className="font-mono text-8xl font-black tabular-nums">{phase.n}</p>
  if (phase.kind === "wait")
    return (
      <div className="space-y-3 text-center">
        <p className="font-mono text-8xl font-black tabular-nums">{phase.secondsLeft}</p>
        <p className="text-white/60">곧 국기판이 나와요. 머릿속으로 떠올려 보세요</p>
      </div>
    )
  const code = shown?.[phase.index]
  return (
    <div className="flex w-full flex-col items-center gap-4">
      {code ? (
        // key 로 국기마다 새로 그려 같은 자리에서 바뀌는 게 눈에 띄게 한다
        <div key={`${phase.lap}-${phase.index}`} className="w-full max-w-[min(80%,calc((100dvh-16rem)*4/3))] animate-in fade-in duration-150">
          <FlagImage code={code} className="rounded-lg shadow-2xl ring-1 ring-white/10" />
        </div>
      ) : (
        <p className="text-xl font-semibold text-white/80">{hiddenHint}</p>
      )}
      <p className="font-mono text-sm text-white/50 tabular-nums">
        {phase.lap}번째 · {phase.index + 1} / {config.show}
      </p>
    </div>
  )
}

/**
 * 서버 시각에 맞춘 라운드 진행. elapsedMs(문제를 낸 뒤 지난 시간, 서버 기준)로 기준 시각을 잡고 0.1초마다 장면을 고른다.
 * 응답 지연만큼 늦게 잡히므로, 같은 라운드에서 여러 번 받으면 가장 이른 기준 시각을 쓴다.
 */
export function useRoundClock(roundId: string | null, elapsedMs: number | null): number | null {
  const [anchor, setAnchor] = useState<{ id: string; at: number } | null>(null)
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (!roundId || elapsedMs === null) return
    const at = Date.now() - elapsedMs
    setAnchor((a) => (a && a.id === roundId && a.at <= at ? a : { id: roundId, at })) // eslint-disable-line react-hooks/set-state-in-effect -- 서버 시각 표본을 받을 때마다 기준 시각을 다듬는다
  }, [roundId, elapsedMs])

  useEffect(() => {
    if (!roundId) return
    const tick = () => setNow(Date.now())
    tick()
    const id = setInterval(tick, 100)
    return () => clearInterval(id)
  }, [roundId])

  if (!anchor || anchor.id !== roundId || now === 0) return null
  return now - anchor.at
}

/** 라운드 이름: "라운드 2 / 3" 또는 "연장전 1" */
export function stageLabel(round: { overtime: boolean; stage_no: number | null } | null | undefined) {
  if (!round) return ""
  return round.overtime ? `연장전 ${round.stage_no ?? 1}` : `라운드 ${round.stage_no ?? 1} / ${REGULAR_ROUNDS}`
}

/**
 * 라운드 진행 화면: 시간표대로 안내 → 국기 → 대기를 보여 주고, 고르기 시간이 되면 renderPick 을 그린다
 */
export function FlagTimeline({
  config,
  roundId,
  elapsedMs,
  shown,
  title,
  hiddenHint,
  renderPick,
}: {
  config: FlagConfig
  roundId: string
  elapsedMs: number
  shown: string[] | null
  title: string
  hiddenHint?: string
  renderPick: () => ReactNode
}) {
  const ms = useRoundClock(roundId, elapsedMs)
  if (ms === null) return null
  const phase = flagPhaseAt(config, ms)
  if (phase.kind === "pick") return <>{renderPick()}</>
  return <FlagFrame phase={phase} shown={shown} config={config} title={title} hiddenHint={hiddenHint} />
}
