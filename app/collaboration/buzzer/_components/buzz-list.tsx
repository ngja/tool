"use client"

import { Check, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDelta } from "@/lib/buzzer/logic"
import type { RankedBuzz } from "@/lib/buzzer/types"
import { cn } from "@/lib/utils"

type BuzzListProps = {
  buzzes: RankedBuzz[]
  currentTurnId: string | null
  /** 없으면 읽기 전용(전광판) */
  onJudge?: (buzz: RankedBuzz, correct: boolean) => void
  judgeDisabled?: boolean
  size?: "default" | "large"
}

export function BuzzList({ buzzes, currentTurnId, onJudge, judgeDisabled, size = "default" }: BuzzListProps) {
  const large = size === "large"

  if (buzzes.length === 0) {
    return (
      <p className={cn("py-8 text-center text-muted-foreground", large && "py-16 text-3xl")}>
        아직 누른 사람이 없습니다
      </p>
    )
  }

  return (
    <ol className={cn("space-y-2", large && "space-y-4")}>
      {buzzes.map((b) => {
        const isTurn = b.participant_id === currentTurnId && !b.result
        return (
          <li
            key={b.id}
            className={cn(
              "flex items-center gap-3 rounded-lg border px-4 py-3 transition-colors",
              large && "gap-6 rounded-2xl px-8 py-6",
              isTurn && "border-amber-400 bg-amber-400/10 ring-2 ring-amber-400/50",
              b.result === "correct" && "border-emerald-500 bg-emerald-500/10",
              b.result === "wrong" && "opacity-50",
            )}
          >
            <span
              className={cn(
                "flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted font-mono font-bold",
                large && "h-16 w-16 text-3xl",
                b.rank === 1 && "bg-primary text-primary-foreground",
              )}
            >
              {b.rank}
            </span>
            <span className={cn("flex-1 truncate font-medium", large && "text-4xl font-bold", b.result === "wrong" && "line-through")}>
              {b.name}
            </span>
            {b.rank > 1 && (
              <span className={cn("font-mono text-sm text-muted-foreground", large && "text-2xl")}>{formatDelta(b.delta_ms)}</span>
            )}
            {isTurn && <Badge className="bg-amber-400 text-amber-950 hover:bg-amber-400">차례</Badge>}
            {b.result === "correct" && <Badge className="bg-emerald-500 hover:bg-emerald-500">정답</Badge>}
            {b.result === "wrong" && <Badge variant="secondary">오답</Badge>}
            {onJudge && !b.result && (
              <div className="flex gap-1">
                <Button
                  size="sm"
                  variant="outline"
                  className="border-emerald-500 text-emerald-600 hover:bg-emerald-500 hover:text-white"
                  disabled={judgeDisabled}
                  onClick={() => onJudge(b, true)}
                  aria-label={`${b.name} 정답`}
                >
                  <Check className="h-4 w-4" />
                  정답
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-red-500 text-red-600 hover:bg-red-500 hover:text-white"
                  disabled={judgeDisabled}
                  onClick={() => onJudge(b, false)}
                  aria-label={`${b.name} 오답`}
                >
                  <X className="h-4 w-4" />
                  오답
                </Button>
              </div>
            )}
          </li>
        )
      })}
    </ol>
  )
}
