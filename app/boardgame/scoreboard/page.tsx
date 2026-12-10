"use client"

import { useEffect, useMemo, useState } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Progress } from "@/components/ui/progress"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Eye, EyeOff, Plus, RotateCcw, Trash2, Trophy, UserPlus, X } from "lucide-react"
import { cn } from "@/lib/utils"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import {
  addItem,
  addPlayer,
  clearScores,
  computeRanks,
  computeTotals,
  countFilled,
  createBoard,
  loadBoard,
  parseScore,
  removeItem,
  removePlayer,
  renameItem,
  renamePlayer,
  setHideMode,
  setRevealed,
  setScore,
  setWinRule,
  type Scoreboard,
  type WinRule,
} from "@/lib/boardgame/scoreboard"

const STORAGE_KEY = "boardgame-scoreboard"

type Confirm = { title: string; description: string; action: () => void }

const formatScore = (n: number) => n.toLocaleString("ko-KR", { maximumFractionDigits: 6 })

// 플레이어 열 구분용 연한 배경색. 열 순서대로 돌아가며 쓴다(호박색은 1위 강조용이라 뺐다)
const COLUMN_TINTS = [
  "bg-sky-500/10 dark:bg-sky-400/15",
  "bg-rose-500/10 dark:bg-rose-400/15",
  "bg-emerald-500/10 dark:bg-emerald-400/15",
  "bg-violet-500/10 dark:bg-violet-400/15",
  "bg-orange-500/10 dark:bg-orange-400/15",
  "bg-teal-500/10 dark:bg-teal-400/15",
  "bg-pink-500/10 dark:bg-pink-400/15",
  "bg-indigo-500/10 dark:bg-indigo-400/15",
]
const tint = (col: number) => COLUMN_TINTS[col % COLUMN_TINTS.length]

// 칸을 처음 누르면 커서를 두지 않고 값 전체를 선택해, 바로 입력하면 새 값으로 바뀌게 한다.
// 이미 편집 중인 칸을 다시 누르면 평소처럼 커서를 옮길 수 있다.
const selectAllOnMouseDown = (e: React.MouseEvent<HTMLInputElement>) => {
  const el = e.currentTarget
  if (document.activeElement === el) return
  e.preventDefault()
  el.focus()
  el.select()
}

export default function ScoreboardPage() {
  const [board, setBoard] = useState<Scoreboard>(createBoard)
  const [loaded, setLoaded] = useState(false)
  const [confirm, setConfirm] = useState<Confirm | null>(null)

  // 서버 렌더와 맞추기 위해 저장된 점수판은 마운트 후에 불러온다(외부 저장소와의 1회 동기화)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setBoard(loadBoard(localStorage.getItem(STORAGE_KEY)))
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify(board))
  }, [board, loaded])

  const totals = useMemo(() => computeTotals(board), [board])
  const ranks = useMemo(() => computeRanks(board, totals), [board, totals])
  const progress = useMemo(() => countFilled(board), [board])
  const showTotals = !board.hideMode || board.revealed

  const winners = board.players.filter((p) => ranks[p.id] === 1)
  const showWinner = showTotals && progress.filled > 0 && board.players.length > 1

  const update = (fn: (b: Scoreboard) => Scoreboard) => setBoard((b) => fn(b))

  const hasPlayerScores = (playerId: string) =>
    board.items.some((i) => parseScore(board.scores[i.id]?.[playerId]) !== null)
  const hasItemScores = (itemId: string) =>
    board.players.some((p) => parseScore(board.scores[itemId]?.[p.id]) !== null)

  const handleRemovePlayer = (playerId: string, name: string) => {
    const action = () => update((b) => removePlayer(b, playerId))
    if (!hasPlayerScores(playerId)) return action()
    setConfirm({ title: "플레이어 삭제", description: `"${name || "이름 없음"}" 열과 입력한 점수를 삭제할까요?`, action })
  }

  const handleRemoveItem = (itemId: string, name: string) => {
    const action = () => update((b) => removeItem(b, itemId))
    if (!hasItemScores(itemId)) return action()
    setConfirm({ title: "항목 삭제", description: `"${name || "이름 없음"}" 행과 입력한 점수를 삭제할까요?`, action })
  }

  const handleReveal = () => {
    update((b) => setRevealed(b, true))
    if (progress.filled > 0) triggerRandomConfetti()
  }

  // Enter 로 같은 플레이어의 다음 항목 칸으로 이동
  const focusCell = (row: number, col: number) => {
    const el = document.querySelector<HTMLInputElement>(`[data-cell="${row}-${col}"]`)
    if (el) {
      el.focus()
      el.select()
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Scoreboard</h1>
        <p className="text-muted-foreground">
          플레이어와 점수 항목을 추가해 어떤 보드게임이든 점수를 계산합니다
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>설정</CardTitle>
          <CardDescription>입력한 내용은 이 브라우저에 자동 저장됩니다</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-4">
          <div className="flex items-center gap-3">
            <Label>승리 기준</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              value={board.winRule}
              onValueChange={(v) => v && update((b) => setWinRule(b, v as WinRule))}
            >
              <ToggleGroupItem value="high" className="px-3">높은 점수</ToggleGroupItem>
              <ToggleGroupItem value="low" className="px-3">낮은 점수</ToggleGroupItem>
            </ToggleGroup>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="hide-mode"
              checked={board.hideMode}
              onCheckedChange={(on) => update((b) => setHideMode(b, on))}
            />
            <Label htmlFor="hide-mode">합계 가리기</Label>
          </div>

          <div className="flex gap-2 sm:ml-auto">
            <Button
              variant="outline"
              onClick={() =>
                setConfirm({
                  title: "점수 초기화",
                  description: "플레이어와 항목은 그대로 두고 입력한 점수만 지웁니다.",
                  action: () => update(clearScores),
                })
              }
            >
              <RotateCcw className="h-4 w-4" />
              점수 초기화
            </Button>
            <Button
              variant="outline"
              onClick={() =>
                setConfirm({
                  title: "전체 초기화",
                  description: "플레이어, 항목, 점수를 모두 지우고 처음 상태로 돌아갑니다.",
                  action: () => setBoard(createBoard()),
                })
              }
            >
              <Trash2 className="h-4 w-4" />
              전체 초기화
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-6">
          <div className="overflow-x-auto">
            <table className="w-full border-separate border-spacing-0 text-sm">
              <thead>
                <tr>
                  {/* 추가 버튼은 표의 시작(모서리)에 둬서 행·열이 늘어나도 위치가 바뀌지 않는다 */}
                  <th className="sticky left-0 z-10 w-52 min-w-52 border-b bg-card p-2 text-left">
                    <div className="flex justify-between gap-1">
                      <Button variant="outline" size="sm" onClick={() => update(addItem)}>
                        <Plus className="h-4 w-4" />
                        항목
                      </Button>
                      <Button variant="outline" size="sm" onClick={() => update(addPlayer)}>
                        <UserPlus className="h-4 w-4" />
                        플레이어
                      </Button>
                    </div>
                  </th>
                  {board.players.map((p, col) => (
                    <th key={p.id} className={cn("min-w-32 border-b p-2", tint(col))}>
                      <div className="flex items-center gap-1">
                        <Input
                          value={p.name}
                          onChange={(e) => update((b) => renamePlayer(b, p.id, e.target.value))}
                          placeholder="이름"
                          className="h-8 bg-background text-center font-semibold"
                          aria-label="플레이어 이름"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground"
                          disabled={board.players.length <= 1}
                          onClick={() => handleRemovePlayer(p.id, p.name)}
                          aria-label="플레이어 삭제"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>

              <tbody>
                {board.items.map((item, row) => (
                  <tr key={item.id}>
                    <th className="sticky left-0 z-10 border-b bg-card p-2 font-normal">
                      <div className="flex items-center gap-1">
                        <Input
                          value={item.name}
                          onChange={(e) => update((b) => renameItem(b, item.id, e.target.value))}
                          placeholder="항목 이름"
                          className="h-8"
                          aria-label="항목 이름"
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 shrink-0 text-muted-foreground"
                          disabled={board.items.length <= 1}
                          onClick={() => handleRemoveItem(item.id, item.name)}
                          aria-label="항목 삭제"
                        >
                          <X className="h-4 w-4" />
                        </Button>
                      </div>
                    </th>
                    {board.players.map((p, col) => {
                      const raw = board.scores[item.id]?.[p.id] ?? ""
                      const invalid = raw.trim() !== "" && parseScore(raw) === null
                      return (
                        <td key={p.id} className={cn("border-b p-2", tint(col))}>
                          <Input
                            data-cell={`${row}-${col}`}
                            value={raw}
                            inputMode="decimal"
                            placeholder="0"
                            onMouseDown={selectAllOnMouseDown}
                            onFocus={(e) => e.currentTarget.select()}
                            onChange={(e) => update((b) => setScore(b, item.id, p.id, e.target.value))}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" && !e.nativeEvent.isComposing) {
                                e.preventDefault()
                                focusCell(row + 1, col)
                              }
                            }}
                            aria-label={`${p.name} ${item.name} 점수`}
                            aria-invalid={invalid || undefined}
                            className="h-9 bg-background text-right tabular-nums"
                          />
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>

              <tfoot>
                <tr>
                  <th className="sticky left-0 z-10 border-t-2 bg-card p-2 text-left text-base font-semibold">
                    합계
                  </th>
                  {board.players.map((p, col) => {
                    const isWinner = showWinner && ranks[p.id] === 1
                    return (
                      <td
                        key={p.id}
                        className={cn(
                          "border-t-2 p-2 text-center transition-colors",
                          tint(col),
                          isWinner && "ring-2 ring-inset ring-amber-400",
                        )}
                      >
                        {showTotals ? (
                          <div className="space-y-0.5">
                            <div className="text-2xl font-bold tabular-nums">{formatScore(totals[p.id])}</div>
                            <div
                              className={cn(
                                "flex items-center justify-center gap-1 text-xs text-muted-foreground",
                                isWinner && "font-semibold text-amber-600 dark:text-amber-400",
                              )}
                            >
                              {isWinner && <Trophy className="h-3 w-3" />}
                              {ranks[p.id]}위
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-0.5 text-muted-foreground">
                            <div className="text-2xl font-bold tracking-widest">???</div>
                            <div className="text-xs">가려짐</div>
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              </tfoot>
            </table>
          </div>

          {board.hideMode && (
            <div className="mt-6 flex flex-col gap-4 rounded-lg border bg-muted/40 p-4 sm:flex-row sm:items-center">
              <div className="flex-1 space-y-2">
                <div className="flex justify-between text-sm">
                  <span className="text-muted-foreground">입력한 칸</span>
                  <span className="font-medium tabular-nums">
                    {progress.filled} / {progress.total}
                  </span>
                </div>
                <Progress value={progress.total ? (progress.filled / progress.total) * 100 : 0} />
              </div>
              {board.revealed ? (
                <Button variant="outline" onClick={() => update((b) => setRevealed(b, false))}>
                  <EyeOff className="h-4 w-4" />
                  다시 가리기
                </Button>
              ) : (
                <Button onClick={handleReveal}>
                  <Eye className="h-4 w-4" />
                  결과 공개
                </Button>
              )}
            </div>
          )}

          {showWinner && (
            <div className="mt-6 flex items-center justify-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4">
              <Trophy className="h-6 w-6 text-amber-600 dark:text-amber-400" />
              <span className="text-lg font-semibold">
                {winners.length > 1 ? "공동 1위" : "1위"}: {winners.map((p) => p.name || "이름 없음").join(", ")}
              </span>
              <span className="text-muted-foreground tabular-nums">({formatScore(totals[winners[0].id])}점)</span>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={confirm !== null} onOpenChange={(open) => !open && setConfirm(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{confirm?.title}</DialogTitle>
            <DialogDescription>{confirm?.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirm(null)}>
              취소
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                confirm?.action()
                setConfirm(null)
              }}
            >
              확인
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
