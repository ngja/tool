"use client"

import { ChevronDown, ChevronUp } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import type { Criterion } from "@/lib/marble/engine"
import type { Snapshot } from "./use-marble-race"

const ROW_H = 40

export function RankingPanel({ snapshot, criterion, className }: { snapshot: Snapshot; criterion: Criterion; className?: string }) {
  return (
    <Card className={cn("gap-3 py-4", className)}>
      <CardHeader className="flex flex-row items-baseline justify-between px-4">
        <CardTitle className="text-base">순위</CardTitle>
        <span className="font-mono text-sm text-muted-foreground tabular-nums">{snapshot.timer}</span>
      </CardHeader>
      <CardContent className="px-4">
        {snapshot.rows.length === 0 && <p className="text-sm text-muted-foreground">참가자를 넣으면 여기에 순위가 나와요</p>}
        <div className="max-h-[480px] overflow-y-auto">
          <ol className="relative" style={{ height: snapshot.rows.length * ROW_H }}>
            {snapshot.rows.map((r) => (
              <li
                key={r.id}
                className={cn(
                  "absolute inset-x-0 flex h-9 items-center gap-2 rounded-md border px-2 text-sm transition-[top] duration-400 ease-out",
                  r.candidate ? "border-foreground bg-muted/50" : "border-border/60",
                )}
                style={{ top: (r.rank - 1) * ROW_H }}
              >
                <span className="w-4 font-mono font-bold text-muted-foreground tabular-nums">{r.rank}</span>
                <span className="size-3 shrink-0 rounded-full" style={{ background: r.color }} />
                <span className="min-w-0 flex-1 truncate font-semibold">{r.name}</span>
                {r.trend === 1 && <ChevronUp className="size-3.5 text-green-700 dark:text-green-500" aria-label="순위 상승" />}
                {r.trend === -1 && <ChevronDown className="size-3.5 text-red-700 dark:text-red-500" aria-label="순위 하락" />}
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">{r.note}</span>
              </li>
            ))}
          </ol>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
          테두리가 진한 줄이 지금 당첨될 구슬이에요 · {criterion === "first" ? "1등이 당첨" : "꼴등이 당첨"}
        </p>
      </CardContent>
    </Card>
  )
}
