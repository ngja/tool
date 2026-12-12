"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { pileMaxHeight, type CubePile } from "@/lib/game/cube-count"

/** 정답 풀이: 위에서 내려다본 칸마다 쌓인 개수 */
export function SolutionCard({ pile }: { pile: CubePile }) {
  const top = pileMaxHeight(pile)
  const columns = pile.heights.flat().filter((h) => h > 0)
  // 최상(7칸)도 휴대폰 폭에 들어가도록 넓은 더미는 칸을 줄인다
  const cell = pile.width >= 6 ? "2rem" : "2.5rem"
  return (
    <Card>
      <CardHeader>
        <CardTitle>풀이</CardTitle>
        <CardDescription>위에서 내려다본 모습 · 칸마다 쌓인 큐브 수</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="mx-auto grid w-fit gap-1" style={{ gridTemplateColumns: `repeat(${pile.width}, ${cell})` }}>
          {pile.heights.flatMap((row, z) =>
            row.map((h, x) => (
              <div
                key={`${z}-${x}`}
                className={cn(
                  "flex aspect-square items-center justify-center rounded-md text-sm font-semibold tabular-nums",
                  h === 0 ? "border border-dashed border-border" : "text-white",
                )}
                style={h > 0 ? { background: `hsl(200 80% ${56 - (26 * h) / top}%)` } : undefined}
              >
                {h > 0 ? h : ""}
              </div>
            )),
          )}
        </div>
        <p className="text-center text-sm text-muted-foreground">
          {columns.join(" + ")} = <span className="font-semibold text-foreground">{pile.total}개</span>
        </p>
      </CardContent>
    </Card>
  )
}
