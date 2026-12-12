"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { findRectangles, type RectPuzzle } from "@/lib/game/rect-count"
import { RectGrid } from "./rect-board"

/** 정답 풀이: 합이 타깃 넘버가 되는 직사각형을 하나씩 작은 판에 칠해 보여준다 */
export function RectSolution({ puzzle }: { puzzle: RectPuzzle }) {
  const areas = findRectangles(puzzle.grid, puzzle.target)
  return (
    <Card>
      <CardHeader>
        <CardTitle>풀이</CardTitle>
        <CardDescription>
          합이 {puzzle.target}이 되는 직사각형 {areas.length}개
        </CardDescription>
      </CardHeader>
      <CardContent>
        {areas.length === 0 ? (
          <p className="text-center text-sm text-muted-foreground">합이 맞는 직사각형이 없어요</p>
        ) : (
          <ol className="grid grid-cols-3 gap-3">
            {areas.map((a, i) => {
              const sum: number[] = []
              for (let r = a.top; r <= a.bottom; r++)
                for (let c = a.left; c <= a.right; c++) {
                  const v = puzzle.grid[r][c]
                  if (v) sum.push(v) // 빈칸(0)은 식에서 뺀다
                }
              return (
                <li key={`${a.top}-${a.left}-${a.bottom}-${a.right}`} className="space-y-1">
                  <RectGrid grid={puzzle.grid} highlight={a} tone="light" className="w-full" />
                  <p className="text-center text-xs text-muted-foreground" title={`${sum.join(" + ")} = ${puzzle.target}`}>
                    {i + 1}. {a.bottom - a.top + 1}×{a.right - a.left + 1}
                  </p>
                </li>
              )
            })}
          </ol>
        )}
      </CardContent>
    </Card>
  )
}
