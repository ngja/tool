"use client"

import { useEffect, useState } from "react"
import { Badge } from "@/components/ui/badge"
import { cn } from "@/lib/utils"
import { FLAG_DIFFICULTIES, nextStage, REGULAR_ROUNDS, type FlagConfig, type FlagDifficulty, type NextStage, type PlayedRound } from "@/lib/game/flag-memory"
import type { PartyHistoryRound } from "@/lib/game/party/types"

export const FLAG_BASE_PATH = "/game/flags"
export const FLAG_TIME_LIMITS = [0, 20, 30, 45, 60]

export const configOf = (difficulty: string | null | undefined): FlagConfig =>
  FLAG_DIFFICULTIES[(difficulty && difficulty in FLAG_DIFFICULTIES ? difficulty : "normal") as FlagDifficulty]

/** 서버 기록을 경기 진행 계산용으로 바꾼다(참가자 null = 그때 방 전체) */
export function toPlayed(history: PartyHistoryRound[] | null | undefined, ids: string[]): PlayedRound[] {
  return (history ?? []).map((h) => ({ participants: h.participants ?? ids, scores: h.scores, overtime: h.overtime }))
}

/** 지금 경기의 다음 할 일(다음 라운드 / 연장전 / 끝) */
export function matchOutcome(history: PartyHistoryRound[] | null | undefined, ids: string[]): NextStage {
  return nextStage(ids, toPlayed(history, ids))
}

/** 같은 key 에서 ms 뒤(서버 기준 남은 시간)에 true 가 된다. 이미 지났으면 바로 true */
export function useReached(key: string | null, ms: number | null | undefined): boolean {
  const [reached, setReached] = useState<string | null>(null)
  useEffect(() => {
    if (!key || ms === null || ms === undefined) return
    if (ms <= 0) {
      setReached(key) // eslint-disable-line react-hooks/set-state-in-effect -- 이미 지난 시각이면 바로 표시
      return
    }
    const id = setTimeout(() => setReached(key), ms)
    return () => clearTimeout(id)
  }, [key, ms])
  return !!key && reached === key
}

/** 라운드별 점수표. 정규 3라운드 + 연장전, 합계(정규만), 탈락자 표시 */
export function FlagScoreTable({
  players,
  history,
  eliminated,
  me,
  tone = "light",
  limit,
}: {
  players: { id: string; name: string; score: number }[]
  history: PartyHistoryRound[]
  eliminated?: string | null
  me?: string | null
  tone?: "light" | "dark"
  limit?: number
}) {
  const regular = history.filter((h) => !h.overtime)
  const overtime = history.filter((h) => h.overtime)
  const dark = tone === "dark"
  const rows = limit ? players.slice(0, limit) : players
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className={cn("text-xs", dark ? "text-white/50" : "text-muted-foreground")}>
          <th className="py-1 text-left font-normal">이름</th>
          {Array.from({ length: REGULAR_ROUNDS }, (_, i) => (
            <th key={i} className="w-8 py-1 text-center font-normal">
              R{i + 1}
            </th>
          ))}
          {overtime.map((_, i) => (
            <th key={`o${i}`} className="w-8 py-1 text-center font-normal">
              연{i + 1}
            </th>
          ))}
          <th className="w-10 py-1 text-right font-normal">합계</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr
            key={p.id}
            className={cn(
              "border-t",
              dark ? "border-white/10" : "",
              p.id === me && (dark ? "bg-white/10" : "bg-primary/5 font-semibold"),
              eliminated === p.id && (dark ? "text-rose-300" : "text-rose-600 dark:text-rose-400"),
            )}
          >
            <td className="max-w-0 truncate py-1.5 pr-1 font-medium">
              {p.name}
              {eliminated === p.id && (
                <Badge variant="destructive" className="ml-1.5 px-1.5 py-0 text-[10px]">
                  탈락
                </Badge>
              )}
            </td>
            {Array.from({ length: REGULAR_ROUNDS }, (_, i) => (
              <td key={i} className="py-1.5 text-center tabular-nums">
                {regular[i] ? (regular[i].scores[p.id] ?? 0) : ""}
              </td>
            ))}
            {overtime.map((h, i) => (
              <td key={`o${i}`} className={cn("py-1.5 text-center tabular-nums", dark ? "text-amber-300" : "text-amber-600 dark:text-amber-400")}>
                {h.participants && !h.participants.includes(p.id) ? "" : (h.scores[p.id] ?? 0)}
              </td>
            ))}
            <td className="py-1.5 text-right font-semibold tabular-nums">{p.score}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
