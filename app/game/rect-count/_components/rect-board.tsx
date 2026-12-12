"use client"

import { cn } from "@/lib/utils"
import type { RectArea, RectCell, RectPuzzle } from "@/lib/game/rect-count"
import type { BoardProps } from "../../_party/adapter"

const CELL = 100
const GAP = 8

const inArea = (a: RectArea | null | undefined, r: number, c: number) => !!a && r >= a.top && r <= a.bottom && c >= a.left && c <= a.right

/**
 * 숫자판 SVG. 감싸는 상자 크기에 맞춰 비율을 유지한 채 늘어난다.
 * tone="dark" 는 큰 판(검은 무대), "light" 는 풀이 카드의 작은 판.
 * 0 은 숫자 없는 빈칸(다른 칸과 똑같이 그리고 숫자만 뺀다), null 은 판 밖이라 아무것도 그리지 않는다.
 */
export function RectGrid({
  grid,
  highlight,
  tone = "dark",
  className,
}: {
  grid: RectCell[][]
  highlight?: RectArea | null
  tone?: "dark" | "light"
  className?: string
}) {
  const rows = grid.length
  const cols = grid[0]?.length ?? 0
  const dark = tone === "dark"
  return (
    <svg viewBox={`0 0 ${cols * CELL} ${rows * CELL}`} className={className} role="img" aria-label={`${rows}행 ${cols}열 숫자판`}>
      {grid.map((row, r) =>
        row.map((v, c) => {
          if (v === null) return null
          const on = inArea(highlight, r, c)
          const blank = v === 0
          return (
            <g key={`${r}-${c}`}>
              <rect
                x={c * CELL + GAP / 2}
                y={r * CELL + GAP / 2}
                width={CELL - GAP}
                height={CELL - GAP}
                rx={14}
                className={cn(dark ? (on ? "fill-amber-400" : "fill-slate-800 stroke-slate-600") : on ? "fill-amber-400" : "fill-muted")}
                strokeWidth={dark && !on ? 2 : 0}
              />
              {!blank && (
                <text
                  x={c * CELL + CELL / 2}
                  y={r * CELL + CELL / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={54}
                  fontWeight={700}
                  className={cn("tabular-nums", on ? "fill-slate-900" : dark ? "fill-white" : "fill-foreground")}
                >
                  {v}
                </text>
              )}
            </g>
          )
        }),
      )}
      {highlight && (
        <rect
          x={highlight.left * CELL + 2}
          y={highlight.top * CELL + 2}
          width={(highlight.right - highlight.left + 1) * CELL - 4}
          height={(highlight.bottom - highlight.top + 1) * CELL - 4}
          rx={16}
          fill="none"
          strokeWidth={6}
          className="stroke-amber-600"
        />
      )}
    </svg>
  )
}

/** 큰 판: 위에 타깃 넘버, 아래에 숫자판 */
export function RectBoard({ puzzle, className, children }: BoardProps<RectPuzzle>) {
  return (
    <div className={cn("relative overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] text-white", className)}>
      {puzzle && (
        <div className="absolute inset-0 flex flex-col items-center gap-3 px-4 pb-20 pt-12 sm:gap-4">
          <div className="flex items-center gap-3">
            <span className="text-sm text-white/70 sm:text-base">타깃 넘버</span>
            <span className="rounded-xl bg-amber-400 px-4 py-1 font-mono text-3xl font-black tabular-nums text-slate-900 sm:text-4xl">{puzzle.target}</span>
          </div>
          <div className="min-h-0 w-full flex-1">
            <RectGrid grid={puzzle.grid} className="h-full w-full" />
          </div>
        </div>
      )}
      {children}
    </div>
  )
}
