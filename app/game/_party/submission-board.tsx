"use client"

import { Clock, Timer } from "lucide-react"
import { cn } from "@/lib/utils"
import { formatSubmitTime, submissionRows } from "@/lib/game/party/submission"
import type { PartyParticipant } from "@/lib/game/party/types"

export type SubmissionResult = { text: string; tone: "good" | "bad" | "neutral" }

type Props = {
  participants: PartyParticipant[]
  revealed: boolean
  /** 마감됐는지(공개 전이라도 안 낸 사람은 "미제출") */
  closed?: boolean
  /** 공개 뒤 줄마다 붙일 결과 배지(맞음/틀림, 3개, 승 …). 게임마다 넘겨준다 */
  result?: (p: PartyParticipant) => SubmissionResult | null
  tone?: "light" | "dark"
  className?: string
}

/** 큐브 세기·네모세기: 맞음/틀림 */
export function answerResult(p: PartyParticipant): SubmissionResult | null {
  if (p.answer === null) return null
  return p.correct ? { text: "맞음", tone: "good" } : { text: "틀림", tone: "bad" }
}

const BADGE = {
  light: {
    good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
    bad: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
    neutral: "bg-muted text-muted-foreground",
  },
  dark: {
    good: "bg-emerald-500/20 text-emerald-200",
    bad: "bg-rose-500/20 text-rose-200",
    neutral: "bg-white/10 text-white/70",
  },
}

/** 진행자·전광판 "제출 현황": 낸 순서, 처음 낸 시간(크게), 고쳤으면 마지막 시간(작게), 공개 뒤 결과 */
export function SubmissionBoard({ participants, revealed, closed, result, tone = "light", className }: Props) {
  const rows = submissionRows(participants, revealed, closed)
  const byId = new Map(participants.map((p) => [p.id, p]))
  const submitted = rows.filter((r) => r.status === "submitted").length
  const dark = tone === "dark"

  return (
    <div className={cn("flex min-h-0 flex-col gap-2", className)}>
      <p className={cn("flex items-center gap-1.5 text-sm", dark ? "text-white/60" : "text-muted-foreground")}>
        <Timer className="size-4" />
        제출 현황
        <span className={cn("ml-auto font-mono tabular-nums", dark ? "text-white" : "text-foreground")}>
          {submitted} / {rows.length}명
        </span>
      </p>
      {rows.length === 0 ? (
        <p className={cn("py-4 text-center text-sm", dark ? "text-white/50" : "text-muted-foreground")}>아직 참가자가 없어요</p>
      ) : (
        <ol className="min-h-0 space-y-1 overflow-auto">
          {rows.map((r) => {
            const badge = revealed && result ? result(byId.get(r.id)!) : null
            const done = r.status === "submitted"
            return (
              <li
                key={r.id}
                className={cn(
                  "flex items-center gap-2 rounded-md px-2.5 py-1.5",
                  dark ? "bg-white/5" : "bg-muted/50",
                  r.rank === 1 && "bg-amber-400/15",
                  !done && "opacity-60",
                )}
              >
                <span className={cn("w-5 shrink-0 text-right font-mono text-xs", dark ? "text-white/50" : "text-muted-foreground")}>{r.rank ?? "–"}</span>
                <span className="min-w-0 flex-1 truncate">{r.name}</span>
                {done ? (
                  <span className="flex shrink-0 flex-col items-end leading-tight">
                    <span className="font-mono font-semibold tabular-nums">{formatSubmitTime(r.firstMs!)}</span>
                    {r.edits > 0 && (
                      <span className={cn("text-[11px] tabular-nums", dark ? "text-white/50" : "text-muted-foreground")}>
                        수정 {r.edits}회 · {formatSubmitTime(r.lastMs!)}
                      </span>
                    )}
                  </span>
                ) : (
                  <span className={cn("inline-flex shrink-0 items-center gap-1 text-sm", dark ? "text-white/50" : "text-muted-foreground")}>
                    {r.status === "waiting" && <Clock className="size-3.5" />}
                    {r.status === "waiting" ? "대기" : "미제출"}
                  </span>
                )}
                {badge && <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium", BADGE[tone][badge.tone])}>{badge.text}</span>}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
