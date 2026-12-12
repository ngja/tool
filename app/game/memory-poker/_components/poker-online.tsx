"use client"

import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { bestPicks, handOf, MEMORIZE_MS, POKER_LEAD_MS, pokerPhaseAt, type PokerRound } from "@/lib/game/memory-poker"
import type { PartyParticipant, PokerPuzzle } from "@/lib/game/party/types"
import type { SubmissionResult } from "../../_party/submission-board"
import { useRoundClock } from "../../_party/round-clock"
import { PlayingCard } from "./playing-card"
import { PokerBoard } from "./poker-board"

export const POKER_BASE_PATH = "/game/memory-poker"
export const POKER_TIME_LIMITS = [0, 20, 30, 45, 60]
export const FACE_DOWN: null[] = Array.from({ length: 16 }, () => null)

/** 제출 현황 공개 뒤 배지: 이겼는지 */
export function pokerSubmitResult(p: PartyParticipant): SubmissionResult | null {
  if (p.points === null) return null
  return p.points > 0 ? { text: "승", tone: "good" } : { text: "패", tone: "bad" }
}

/** 서버가 준 자리 번호(문자열) → 숫자. 두 자리가 아니면 null */
export function toPositions(picks: string[] | null | undefined): number[] | null {
  if (!picks || picks.length !== 2) return null
  const ps = picks.map(Number)
  return ps.every((p) => Number.isInteger(p) && p >= 0 && p < 16) ? ps : null
}

/** 판과 공유 카드를 모두 받았으면 계산용 라운드 */
export function fullRound(puzzle: PokerPuzzle | null | undefined): PokerRound | null {
  return puzzle?.board && puzzle.shared ? { board: puzzle.board, shared: puzzle.shared } : null
}

/**
 * 서버 시각에 맞춘 진행 화면: 안내 → 3·2·1 → 16장(board 가 없으면 안내 문구) → 고르기 시간이 되면 renderPick.
 * board 는 외우는 동안에만 쓴다(고르기 화면은 renderPick 이 뒤집힌 판만 그린다)
 */
export function PokerTimeline({
  roundId,
  elapsedMs,
  board,
  title,
  hiddenHint = "큰 화면의 카드를 외우세요",
  renderPick,
}: {
  roundId: string
  elapsedMs: number
  board: string[] | null
  title: string
  hiddenHint?: string
  renderPick: () => ReactNode
}) {
  const ms = useRoundClock(roundId, elapsedMs)
  if (ms === null) return null
  const phase = pokerPhaseAt(ms)
  if (phase.kind === "pick") return <>{renderPick()}</>
  if (phase.kind === "intro")
    return (
      <div className="space-y-2 text-center">
        <p className="text-3xl font-bold">{title}</p>
        <p className="text-white/60">곧 카드 16장이 공개돼요. 카드와 자리를 함께 외우세요</p>
      </div>
    )
  if (phase.kind === "count") return <p className="font-mono text-8xl font-black tabular-nums">{phase.n}</p>
  const left = Math.max(0, POKER_LEAD_MS + MEMORIZE_MS - ms)
  return (
    <div className="flex w-full flex-col items-center gap-3">
      <p className="text-white/70">
        카드와 자리를 외우세요 · <span className="font-mono font-semibold text-white tabular-nums">{phase.secondsLeft}</span>초
      </p>
      {board ? <PokerBoard cards={board} /> : <p className="py-16 text-xl font-semibold text-white/80">{hiddenHint}</p>}
      <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-white/10">
        <div className="h-full bg-amber-400" style={{ width: `${(left / MEMORIZE_MS) * 100}%` }} />
      </div>
    </div>
  )
}

export type PokerEntry = { id: string; name: string; picks: string[] | null; points: number | null }

/** 공개된 판: 앞면 16장, 가장 좋은 두 자리(노란 테두리), 자리별 고른 사람 수 */
export function PokerRevealBoard({ round, entries, mine, reserve }: { round: PokerRound; entries: PokerEntry[]; mine?: number[] | null; reserve?: string }) {
  const best = bestPicks(round)
  const counts = new Map<number, number>()
  for (const e of entries) for (const p of toPositions(e.picks) ?? []) counts.set(p, (counts.get(p) ?? 0) + 1)
  return (
    <PokerBoard
      cards={round.board}
      highlight={best.picks[0]}
      picked={mine ?? []}
      reserve={reserve}
      marks={Object.fromEntries(
        [...counts].map(([pos, n]) => [
          pos,
          <span key={pos} className="flex size-6 items-center justify-center rounded-full bg-sky-500 text-xs font-bold text-white shadow">
            {n}
          </span>,
        ]),
      )}
    />
  )
}

/** 사람별 고른 두 카드와 족보, 승자 표시 */
export function PokerResultList({ round, entries, me, tone = "light", limit }: { round: PokerRound; entries: PokerEntry[]; me?: string | null; tone?: "light" | "dark"; limit?: number }) {
  const dark = tone === "dark"
  const rows = entries
    .map((e) => ({ ...e, hand: handOf(round, toPositions(e.picks)) }))
    .sort((a, b) => (b.points ?? -1) - (a.points ?? -1) || (b.hand?.value ?? -1) - (a.hand?.value ?? -1) || a.name.localeCompare(b.name))
  const best = bestPicks(round)
  return (
    <div className="space-y-2">
      <p className={cn("text-sm", dark ? "text-white/60" : "text-muted-foreground")}>
        가장 좋은 패: <span className={cn("font-semibold", dark ? "text-amber-300" : "text-amber-600 dark:text-amber-400")}>{best.hand.label}</span>
      </p>
      <ul className={cn("divide-y", dark && "divide-white/10")}>
        {(limit ? rows.slice(0, limit) : rows).map((e) => {
          const won = (e.points ?? 0) > 0
          const ps = toPositions(e.picks)
          return (
            <li key={e.id} className={cn("flex items-center gap-2 py-1.5", e.id === me && (dark ? "bg-white/10" : "bg-primary/5"))}>
              <span className="min-w-0 flex-1 truncate font-medium">{e.name}</span>
              {ps ? (
                <>
                  {ps.map((p) => (
                    <div key={p} className="w-6 shrink-0">
                      <PlayingCard card={round.board[p]} />
                    </div>
                  ))}
                  <span className={cn("w-28 truncate text-right text-sm", won ? "font-semibold text-amber-500" : dark ? "text-white/60" : "text-muted-foreground")}>{e.hand?.label}</span>
                </>
              ) : (
                <span className={cn("text-sm", dark ? "text-white/50" : "text-muted-foreground")}>안 고름</span>
              )}
              <span className="w-8 text-right">{won && <Badge className="bg-amber-500 px-1.5 text-white">승</Badge>}</span>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** 점수 순위 */
export function PokerStandings({ players, me, tone = "light", limit }: { players: { id: string; name: string; score: number }[]; me?: string | null; tone?: "light" | "dark"; limit?: number }) {
  const dark = tone === "dark"
  const rows = limit ? players.slice(0, limit) : players
  return (
    <ol className="space-y-1">
      {rows.map((p, i) => (
        <li key={p.id} className={cn("flex items-center gap-2 rounded px-1 py-1", p.id === me && (dark ? "bg-white/10" : "bg-primary/5 font-semibold"))}>
          <span className={cn("w-5 text-right text-sm tabular-nums", dark ? "text-white/50" : "text-muted-foreground")}>{i + 1}</span>
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
          <span className="font-semibold tabular-nums">{p.score}점</span>
        </li>
      ))}
    </ol>
  )
}
