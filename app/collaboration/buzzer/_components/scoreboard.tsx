"use client"

import { useState } from "react"
import { Minus, Plus, TimerOff, UserX } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useCountdown } from "@/lib/buzzer/hooks"
import type { ParticipantSummary } from "@/lib/buzzer/types"
import { cn } from "@/lib/utils"

type ScoreboardProps = {
  participants: ParticipantSummary[]
  showScores?: boolean
  onAdjust?: (participant: ParticipantSummary, delta: number) => void
  onKick?: (participant: ParticipantSummary) => void
  onClearPenalty?: (participant: ParticipantSummary) => void
  size?: "default" | "large"
  limit?: number
}

function PenaltyBadge({ remainingMs }: { remainingMs: number }) {
  const seconds = useCountdown(remainingMs)
  if (seconds <= 0) return null
  return (
    <Badge variant="outline" className="border-red-500 font-mono text-red-600 dark:text-red-400">
      {seconds}초
    </Badge>
  )
}

export function Scoreboard({
  participants,
  showScores = true,
  onAdjust,
  onKick,
  onClearPenalty,
  size = "default",
  limit,
}: ScoreboardProps) {
  const [kickTarget, setKickTarget] = useState<ParticipantSummary | null>(null)
  const large = size === "large"
  const list = limit ? participants.slice(0, limit) : participants

  if (participants.length === 0) {
    return <p className="py-6 text-center text-sm text-muted-foreground">아직 참여자가 없습니다</p>
  }

  return (
    <>
      <ul className={cn("divide-y", large && "divide-y-0 space-y-3")}>
        {list.map((p, i) => (
          <li key={p.id} className={cn("flex items-center gap-2 py-2", large && "gap-4 py-1")}>
            {showScores && (
              <span className={cn("w-6 text-right font-mono text-sm text-muted-foreground", large && "w-10 text-2xl")}>{i + 1}</span>
            )}
            <span className={cn("flex-1 truncate", large && "text-3xl font-semibold")}>{p.name}</span>
            <PenaltyBadge remainingMs={p.penalty_remaining_ms} />
            {onClearPenalty && p.penalty_remaining_ms > 0 && (
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onClearPenalty(p)} aria-label={`${p.name} 패널티 해제`} title="패널티 해제">
                <TimerOff className="h-4 w-4" />
              </Button>
            )}
            {onAdjust && (
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onAdjust(p, -1)} aria-label={`${p.name} 점수 1 빼기`}>
                <Minus className="h-4 w-4" />
              </Button>
            )}
            {showScores && (
              <span className={cn("min-w-8 text-center font-mono font-bold tabular-nums", large && "min-w-16 text-3xl")}>{p.score}</span>
            )}
            {onAdjust && (
              <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => onAdjust(p, 1)} aria-label={`${p.name} 점수 1 더하기`}>
                <Plus className="h-4 w-4" />
              </Button>
            )}
            {onKick && (
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7 text-muted-foreground hover:text-destructive"
                onClick={() => setKickTarget(p)}
                aria-label={`${p.name} 내보내기`}
                title="내보내기"
              >
                <UserX className="h-4 w-4" />
              </Button>
            )}
          </li>
        ))}
      </ul>

      {onKick && (
        <Dialog open={!!kickTarget} onOpenChange={(open) => !open && setKickTarget(null)}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>참여자 내보내기</DialogTitle>
              <DialogDescription>
                {kickTarget?.name} 님을 방에서 내보낼까요? 내보낸 사람은 같은 기기로 다시 들어올 수 없습니다.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setKickTarget(null)}>
                취소
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  if (kickTarget) onKick(kickTarget)
                  setKickTarget(null)
                }}
              >
                내보내기
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}
