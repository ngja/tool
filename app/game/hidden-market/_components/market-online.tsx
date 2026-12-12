"use client"

import { Lock } from "lucide-react"
import { cn } from "@/lib/utils"
import type { Segment } from "@/lib/game/hidden-market"
import { changeOf } from "@/lib/game/hidden-market-online"
import type { MarketBoard } from "@/lib/game/party/types"

export const formatWon = (n: number) => `${n.toLocaleString("ko-KR")}원`

/** 다음 규칙 단계가 열리는 라운드(다 열렸으면 null) */
export function nextRevealRound(board: MarketBoard): number | null {
  return board.status === "playing" ? (board.reveal_rounds[board.stage] ?? null) : null
}

/** 종목 i 의 라운드별 가격(가려진 라운드는 null) */
export const seriesOf = (board: MarketBoard, i: number) => board.history.map((h) => h.prices[i])

/** 현재 라운드 가격(가려졌으면 null). 끝났으면 최종가 */
export function currentPrices(board: MarketBoard): (number | null)[] {
  const last = board.history[board.history.length - 1]
  return last ? last.prices : Array(board.companies?.length ?? 0).fill(null)
}

/** 규칙 글 한 줄. 안 열린 칸은 빈칸, 다음에 열릴 칸은 다른 색 빈칸 */
export function RuleText({ segments, className }: { segments: Segment[]; className?: string }) {
  return (
    <span className={cn("leading-relaxed", className)}>
      {segments.map((s, i) =>
        s.k ? <LetterBoxes key={i} words={s.w ?? [1]} next={s.k === "next"} /> : <span key={i}>{s.t}</span>,
      )}
    </span>
  )
}

/** 가려진 칸: 글자 하나에 네모 한 칸, 낱말 사이는 띄운다. 다음에 열릴 칸은 주황색 */
function LetterBoxes({ words, next }: { words: number[]; next: boolean }) {
  const letters = words.reduce((a, b) => a + b, 0)
  return (
    <span role="img" aria-label={`${letters}글자 ${next ? "다음에 공개" : "비공개"}`} className="inline-flex items-center gap-[0.35em] align-[-0.15em]">
      {words.map((n, w) => (
        <span key={w} className="inline-flex gap-px">
          {Array.from({ length: n }, (_, c) => (
            <span
              key={c}
              className={cn(
                "inline-block size-[1.05em] rounded-[3px] border",
                next ? "border-amber-500 bg-amber-400/30" : "border-current opacity-40",
              )}
            />
          ))}
        </span>
      ))}
    </span>
  )
}

export function RuleList({ companies, texts, className }: { companies: string[]; texts: Segment[][]; className?: string }) {
  return (
    <ol className={cn("space-y-2 text-sm", className)}>
      {companies.map((name, i) => (
        <li key={name}>
          <span className="font-semibold">{name}</span> <RuleText segments={texts[i] ?? []} />
        </li>
      ))}
    </ol>
  )
}

/** 작은 선 그래프. null(가려진 라운드)에서는 선이 끊긴다 */
export function Sparkline({ values, className }: { values: (number | null)[]; className?: string }) {
  const known = values.filter((v): v is number => v !== null)
  if (known.length < 2) return <svg className={className} viewBox="0 0 100 30" aria-hidden />
  const min = Math.min(...known)
  const max = Math.max(...known)
  const x = (i: number) => (values.length === 1 ? 50 : (i / (values.length - 1)) * 100)
  const y = (v: number) => (max === min ? 15 : 28 - ((v - min) / (max - min)) * 26)
  const runs: string[] = []
  let run: string[] = []
  values.forEach((v, i) => {
    if (v === null) {
      if (run.length) runs.push(run.join(" "))
      run = []
    } else run.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`)
  })
  if (run.length) runs.push(run.join(" "))
  return (
    <svg className={className} viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden>
      {runs.map((points, i) =>
        points.includes(" ") ? (
          <polyline key={i} points={points} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        ) : (
          <circle key={i} cx={points.split(",")[0]} cy={points.split(",")[1]} r="1.5" fill="currentColor" />
        ),
      )}
    </svg>
  )
}

/** 가격과 변동. 가려졌으면 자물쇠 */
export function PriceCell({ board, stock, className }: { board: MarketBoard; stock: number; className?: string }) {
  const price = currentPrices(board)[stock]
  const round = board.history[board.history.length - 1]?.round ?? board.round
  if (price === null)
    return (
      <span className={cn("inline-flex items-center gap-1 text-muted-foreground", className)}>
        <Lock className="h-3.5 w-3.5" />
        비공개
      </span>
    )
  const change = changeOf(board.history, stock, round)
  return (
    <span className={cn("inline-flex flex-col items-end leading-tight", className)}>
      <span className="font-mono font-semibold tabular-nums">{price.toLocaleString("ko-KR")}</span>
      {change && (
        <span
          className={cn(
            "text-xs tabular-nums",
            change.pct > 0 ? "text-red-600 dark:text-red-400" : change.pct < 0 ? "text-blue-600 dark:text-blue-400" : "text-muted-foreground",
          )}
        >
          {change.pct > 0 ? "▲" : change.pct < 0 ? "▼" : "−"} {Math.abs(change.pct)}%{change.since > 1 && ` (${change.since}라운드 전 대비)`}
        </span>
      )}
    </span>
  )
}

export function StandingsList({ board, meId, className }: { board: MarketBoard; meId?: string | null; className?: string }) {
  if (board.standings.length === 0) return null
  return (
    <ol className={cn("space-y-1 text-sm", className)}>
      {board.standings.map((s) => (
        <li key={s.id} className={cn("flex items-center justify-between gap-2 rounded px-2 py-1", s.id === meId && "bg-primary/10 font-semibold")}>
          <span>
            <span className="inline-block w-8 tabular-nums">{s.rank}위</span>
            {s.name}
          </span>
          <span className="font-mono tabular-nums">{s.assets === null ? "비공개" : formatWon(s.assets)}</span>
        </li>
      ))}
    </ol>
  )
}

/** 지난 라운드 종목별 매수·매도량과 보유 총량 */
export function StatsTable({ board, className }: { board: MarketBoard; className?: string }) {
  const stat = board.stats[board.stats.length - 1]
  if (!stat || !board.companies) return <p className={cn("text-sm text-muted-foreground", className)}>아직 지난 라운드 기록이 없어요</p>
  const cell = (v: number | null) => (v === null ? "?" : v.toLocaleString("ko-KR"))
  return (
    <div className={className}>
      <p className="mb-1 text-xs text-muted-foreground">{stat.round}라운드 매매 현황</p>
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-muted-foreground">
            <th className="text-left font-normal">종목</th>
            <th className="text-right font-normal">매수</th>
            <th className="text-right font-normal">매도</th>
            <th className="text-right font-normal">보유 총량</th>
          </tr>
        </thead>
        <tbody>
          {board.companies.map((name, i) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="text-right font-mono tabular-nums">{cell(stat.buy[i])}</td>
              <td className="text-right font-mono tabular-nums">{cell(stat.sell[i])}</td>
              <td className="text-right font-mono tabular-nums">{cell(stat.hold[i])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
