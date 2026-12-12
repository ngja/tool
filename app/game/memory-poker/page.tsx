"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Check, Eye, Maximize2, Play, RotateCcw, Square, Trophy, UserPlus, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import { pickOrder } from "@/lib/game/flag-memory"
import {
  bestPicks,
  generatePokerRound,
  handOf,
  MEMORIZE_MS,
  PICK_COUNT,
  POKER_LEAD_MS,
  pokerPhaseAt,
  roundWinners,
  type PokerRound,
} from "@/lib/game/memory-poker"
import { OnlineCard } from "../_party/online-card"
import { PlayingCard } from "./_components/playing-card"
import { PokerBoard, SharedCards } from "./_components/poker-board"
import { PokerResultList } from "./_components/poker-online"

const STORAGE_KEY = "game-memory-poker"
const SOLO = "solo"
const MAX_PLAYERS = 12

type Player = { id: string; name: string }
type Saved = { players: Player[] }
/** memorize: 3·2·1 후 16장 / shared: 뒤집힌 판 + 공유 카드(여럿일 때 다 같이 보는 화면) / pass: 넘겨주기 / pick: 고르기 / reveal: 공개 */
type Phase = "setup" | "memorize" | "shared" | "pass" | "pick" | "reveal"

const newId = () => Math.random().toString(36).slice(2, 10)
const FACE_DOWN = Array.from({ length: 16 }, () => null)

export default function MemoryPokerPage() {
  const [players, setPlayers] = useState<Player[]>([])
  const [loaded, setLoaded] = useState(false)
  const [newName, setNewName] = useState("")

  const [phase, setPhase] = useState<Phase>("setup")
  const [matchPlayers, setMatchPlayers] = useState<Player[]>([])
  const [round, setRound] = useState<PokerRound | null>(null)
  const [roundIndex, setRoundIndex] = useState(0)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [order, setOrder] = useState<string[]>([])
  const [pickerIndex, setPickerIndex] = useState(0)
  const [selection, setSelection] = useState<number[]>([])
  const [picks, setPicks] = useState<Record<string, number[]>>({})
  const [scores, setScores] = useState<Record<string, number>>({})
  /** 판마다 이긴 사람 */
  const [history, setHistory] = useState<string[][]>([])
  const [focus, setFocus] = useState(false)

  // 서버 렌더와 맞추기 위해 저장된 참가자는 마운트 후에 불러온다(외부 저장소와의 1회 동기화)
  useEffect(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Saved>
      if (Array.isArray(data.players))
        // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장된 참가자 불러오기
        setPlayers(data.players.filter((p) => p && typeof p.name === "string" && typeof p.id === "string").slice(0, MAX_PLAYERS))
    } catch {
      // 저장된 값이 망가졌으면 빈 목록으로 시작
    }
    setLoaded(true)
  }, [])

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify({ players } satisfies Saved))
  }, [players, loaded])

  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFocus(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [focus])

  const ids = useMemo(() => matchPlayers.map((p) => p.id), [matchPlayers])
  const nameOf = useCallback((id: string) => matchPlayers.find((p) => p.id === id)?.name ?? "", [matchPlayers])
  const solo = matchPlayers.length === 1 && matchPlayers[0].id === SOLO
  // 혼자(연습이든 이름 1명이든)면 연습 규칙이고, 넘겨주기 화면 없이 바로 고른다
  const single = matchPlayers.length === 1

  // 외우기: 0.1초마다 시계를 돌리고, 시간이 다 되면 뒤집는다
  useEffect(() => {
    if (phase !== "memorize") return
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [phase])
  const memo = phase === "memorize" && now > 0 ? pokerPhaseAt(now - startedAt) : null
  useEffect(() => {
    if (memo?.kind === "pick") setPhase(single ? "pick" : "shared") // eslint-disable-line react-hooks/set-state-in-effect -- 외우기 시간이 끝나면 뒤집는다
  }, [memo?.kind, single])

  const startRound = (list: Player[], index: number) => {
    const ps = list.map((p) => p.id)
    setRound(generatePokerRound())
    setRoundIndex(index)
    setOrder(pickOrder(ps, index))
    setPickerIndex(0)
    setSelection([])
    setPicks({})
    // 라운드 안내 2초는 건너뛰고 바로 3·2·1
    const t = Date.now() - (POKER_LEAD_MS - 3000)
    setStartedAt(t)
    setNow(Date.now())
    setPhase("memorize")
  }

  const startMatch = () => {
    const list = players.length > 0 ? players : [{ id: SOLO, name: "나" }]
    setMatchPlayers(list)
    setScores(Object.fromEntries(list.map((p) => [p.id, 0])))
    setHistory([])
    startRound(list, 0)
  }

  const stopMatch = () => {
    setPhase("setup")
    setFocus(false)
    setRound(null)
  }

  const resetScores = () => {
    setScores(Object.fromEntries(ids.map((id) => [id, 0])))
    setHistory([])
  }

  const togglePos = (pos: number) =>
    setSelection((s) => (s.includes(pos) ? s.filter((x) => x !== pos) : s.length >= PICK_COUNT ? s : [...s, pos]))

  const finishPick = () => {
    if (!round || selection.length !== PICK_COUNT) return
    const all = { ...picks, [order[pickerIndex]]: selection }
    setPicks(all)
    setSelection([])
    if (pickerIndex + 1 < order.length) {
      setPickerIndex((i) => i + 1)
      setPhase("pass")
      return
    }
    const winners = roundWinners(round, Object.fromEntries(ids.map((id) => [id, all[id] ?? null])))
    setScores((s) => ({ ...s, ...Object.fromEntries(winners.map((id) => [id, (s[id] ?? 0) + 1])) }))
    setHistory((h) => [...h, winners])
    setPhase("reveal")
    if (winners.length > 0 && (single || winners.length < ids.length)) triggerRandomConfetti()
  }

  const addPlayer = () => {
    const name = newName.trim()
    if (!name || players.length >= MAX_PLAYERS || players.some((p) => p.name === name)) return
    setPlayers((list) => [...list, { id: newId(), name }])
    setNewName("")
  }

  const inMatch = phase !== "setup"
  const roundLabel = `${roundIndex + 1}번째 판`
  const best = useMemo(() => (round && phase === "reveal" ? bestPicks(round) : null), [round, phase])
  const lastWinners = history[history.length - 1] ?? []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Memory Poker</h1>
        <p className="text-muted-foreground">기억 포커 · 16장을 20초 동안 외웠다가, 뒤집힌 판에서 두 장을 골라 공유 카드와 가장 강한 족보를 만드세요</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border px-4 py-3">
        <p className="text-sm text-muted-foreground">16장 20초 → 공유 카드 3장 → 두 자리 고르기 · 판마다 가장 높은 족보가 1점(동점은 모두)</p>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="lg" onClick={() => setFocus(true)} disabled={!inMatch}>
            <Maximize2 />
            크게 보기
          </Button>
          {inMatch ? (
            <Button variant="outline" size="lg" onClick={stopMatch}>
              <Square />
              그만하기
            </Button>
          ) : (
            <Button size="lg" onClick={startMatch}>
              <Play />
              게임 시작
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
        {/* 크게 보기에서도 같은 화면을 그대로 쓰도록, 감싸는 상자만 화면 전체로 바꾼다 */}
        <div
          className={cn(
            "relative flex min-h-[min(78vh,720px)] flex-col overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] text-white",
            focus && "fixed inset-0 z-[60] min-h-0 rounded-none",
          )}
          role={focus ? "dialog" : undefined}
          aria-modal={focus ? true : undefined}
          aria-label={focus ? "기억 포커 크게 보기" : undefined}
        >
          <div className="flex h-12 shrink-0 items-center gap-3 px-4 text-sm text-white/70">
            {inMatch && <span className="font-semibold text-white">{roundLabel}</span>}
            {memo?.kind === "memorize" && <span className="font-mono tabular-nums">{memo.secondsLeft}초</span>}
            {focus && (
              <Button variant="ghost" size="icon" className="ml-auto text-white hover:bg-white/10 hover:text-white" onClick={() => setFocus(false)} aria-label="크게 보기 닫기">
                <X />
              </Button>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-4 pb-6">
            {phase === "setup" && (
              <div className="max-w-md space-y-4 text-center">
                <p className="text-2xl font-bold">기억 포커</p>
                <p className="text-white/70">16장을 20초 동안 외운 뒤, 뒤집힌 판에서 두 자리를 골라 공유 카드 3장과 족보를 만들어요.</p>
                <p className="text-sm text-white/50">
                  {players.length === 0
                    ? "참가자를 추가하지 않으면 혼자 연습해요(가장 좋은 패를 찾으면 1점)."
                    : players.length === 1
                      ? "혼자 할 때는 16장으로 만들 수 있는 가장 좋은 패를 찾아야 1점이에요."
                      : `${players.length}명이 차례로 고르고, 판마다 가장 높은 족보가 1점을 얻어요.`}
                </p>
                <Button size="lg" variant="secondary" onClick={startMatch}>
                  <Play />
                  게임 시작
                </Button>
              </div>
            )}

            {phase === "memorize" && round && memo && memo.kind !== "pick" && (
              <>
                {memo.kind === "memorize" ? (
                  <>
                    <p className="text-white/70">
                      카드와 자리를 외우세요 · <span className="font-mono font-semibold text-white tabular-nums">{memo.secondsLeft}</span>초
                    </p>
                    <PokerBoard cards={round.board} />
                    <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-white/10">
                      <div className="h-full bg-amber-400 transition-[width] duration-100" style={{ width: `${Math.max(0, ((startedAt + POKER_LEAD_MS + MEMORIZE_MS - now) / MEMORIZE_MS) * 100)}%` }} />
                    </div>
                  </>
                ) : (
                  <p className="font-mono text-8xl font-black tabular-nums">{memo.kind === "count" ? memo.n : 3}</p>
                )}
              </>
            )}

            {phase === "shared" && round && (
              <>
                <SharedCards cards={round.shared} />
                <PokerBoard cards={FACE_DOWN} />
                <Button size="lg" variant="secondary" onClick={() => setPhase("pass")}>
                  <Eye />
                  차례로 고르기
                </Button>
              </>
            )}

            {phase === "pass" && (
              <div className="max-w-md space-y-4 text-center">
                <p className="text-sm text-white/60">
                  {pickerIndex + 1} / {order.length}번째
                </p>
                <p className="text-3xl font-bold">{nameOf(order[pickerIndex])}님 차례</p>
                <p className="text-white/60">다른 분들은 화면을 보지 말아 주세요</p>
                <Button size="lg" variant="secondary" onClick={() => setPhase("pick")}>
                  <Eye />
                  고르기 시작
                </Button>
              </div>
            )}

            {phase === "pick" && round && (
              <>
                <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2">
                  {!solo && <span className="font-semibold">{nameOf(order[pickerIndex])}</span>}
                  <SharedCards cards={round.shared} />
                  <Button variant="secondary" onClick={finishPick} disabled={selection.length !== PICK_COUNT}>
                    <Check />
                    {selection.length}/{PICK_COUNT} 확인
                  </Button>
                </div>
                <PokerBoard cards={FACE_DOWN} picked={selection} onPick={togglePos} reserve="18rem" />
              </>
            )}

            {phase === "reveal" && round && best && (
              <>
                <div className="flex w-full flex-wrap items-center justify-center gap-x-4 gap-y-2">
                  <SharedCards cards={round.shared} />
                  <span className="text-sm text-white/70">
                    가장 좋은 패: <span className="font-semibold text-amber-300">{best.hand.label}</span> (노란 테두리)
                  </span>
                  <Button variant="secondary" onClick={() => startRound(matchPlayers, roundIndex + 1)}>
                    <Play />
                    다음 판
                  </Button>
                </div>
                <div className="flex w-full flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center">
                  <PokerBoard
                    cards={round.board}
                    highlight={best.picks[0]}
                    picked={single ? (picks[ids[0]] ?? []) : []}
                    marks={single ? undefined : pickCounts(ids, picks)}
                    reserve="18rem"
                  />
                  {/* 크게 보기에서도 누가 이겼는지 보이도록 판 옆(좁으면 아래)에 각자의 패 */}
                  <div className="w-full max-w-sm rounded-lg bg-white/5 p-3">
                    <PokerResultList
                      round={round}
                      tone="dark"
                      entries={matchPlayers.map((p) => ({
                        id: p.id,
                        name: p.name,
                        picks: picks[p.id]?.map(String) ?? null,
                        points: lastWinners.includes(p.id) ? 1 : 0,
                      }))}
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {!inMatch && <OnlineCard game="poker" basePath="/game/memory-poker" />}
          {inMatch ? (
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <Trophy className="size-5 text-amber-500" />
                  점수
                </CardTitle>
                <CardDescription>판마다 가장 높은 족보가 1점, 동점이면 모두 1점</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <ul className="divide-y">
                  {[...matchPlayers]
                    .sort((a, b) => (scores[b.id] ?? 0) - (scores[a.id] ?? 0))
                    .map((p) => {
                      const hand = phase === "reveal" && round ? handOf(round, picks[p.id]) : null
                      const won = phase === "reveal" && lastWinners.includes(p.id)
                      return (
                        <li key={p.id} className="space-y-1.5 py-2">
                          <div className="flex items-center gap-2">
                            <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                            {won && <Badge className="bg-amber-500 text-white">승</Badge>}
                            <span className="w-10 text-right font-semibold tabular-nums">{scores[p.id] ?? 0}점</span>
                          </div>
                          {hand && round && (
                            <div className="flex items-center gap-2">
                              {picks[p.id].map((pos) => (
                                <div key={pos} className="w-7">
                                  <PlayingCard card={round.board[pos]} />
                                </div>
                              ))}
                              <span className={cn("text-sm", won ? "font-semibold text-amber-600 dark:text-amber-400" : "text-muted-foreground")}>{hand.label}</span>
                            </div>
                          )}
                          {history.length > 0 && (
                            <div className="flex flex-wrap gap-1" aria-label="판별 승리">
                              {history.map((w, i) => (
                                <span key={i} className={cn("size-2 rounded-full", w.includes(p.id) ? "bg-amber-500" : "bg-muted")} />
                              ))}
                            </div>
                          )}
                        </li>
                      )
                    })}
                </ul>
                <Button variant="outline" size="sm" onClick={resetScores}>
                  <RotateCcw />
                  점수 초기화
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>참가자</CardTitle>
                <CardDescription>차례로 한 명씩 고르고, 고르는 동안 다른 사람은 화면을 보지 않아요</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {players.length > 0 && (
                  <ul className="space-y-1.5">
                    {players.map((p) => (
                      <li key={p.id} className="flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground"
                          onClick={() => setPlayers((list) => list.filter((x) => x.id !== p.id))}
                          aria-label={`${p.name} 삭제`}
                        >
                          <X />
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="flex gap-2">
                  <Input
                    placeholder="참가자 이름"
                    value={newName}
                    maxLength={20}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && addPlayer()}
                  />
                  <Button variant="outline" onClick={addPlayer} disabled={!newName.trim() || players.length >= MAX_PLAYERS}>
                    <UserPlus />
                    추가
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>게임 방법</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>52장 중 무작위 16장이 4×4 자리에 20초 동안 공개돼요. 카드와 자리를 함께 외우세요.</li>
            <li>카드가 자리 그대로 뒤집히고, 16장에 없는 카드 중 공유 카드 3장이 공개돼요.</li>
            <li>뒤집힌 판에서 두 자리를 골라(말 놓기) 공유 카드 3장과 합친 5장으로 가장 강한 족보를 만드세요.</li>
            <li>
              족보는 홀덤과 같아요: 하이카드 &lt; 원페어 &lt; 투페어 &lt; 트리플 &lt; 스트레이트 &lt; 플러시 &lt; 풀하우스 &lt; 포카드 &lt; 스트레이트 플러시. 같은
              족보는 조합 숫자가 높은 쪽, 그것도 같으면 나머지 카드 숫자가 높은 쪽이 이겨요. 문양은 비교하지 않아요.
            </li>
            <li>판마다 가장 높은 족보를 만든 사람이 1점, 비기면 비긴 사람 모두 1점이에요. 원하는 만큼 판을 이어 가요.</li>
            <li>혼자 할 때는(온라인 방에 1명뿐일 때도) 16장으로 만들 수 있는 가장 좋은 패를 찾아야 1점이에요.</li>
            <li>혼자 할 때는 16장으로 만들 수 있는 가장 좋은 패와 같은 족보를 만들면 1점이에요.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}

/** 자리별로 고른 사람 수 배지 */
function pickCounts(ids: string[], picks: Record<string, number[]>) {
  const counts = new Map<number, number>()
  for (const id of ids) for (const pos of picks[id] ?? []) counts.set(pos, (counts.get(pos) ?? 0) + 1)
  return Object.fromEntries(
    [...counts].map(([pos, n]) => [
      pos,
      <span key={pos} className="flex size-6 items-center justify-center rounded-full bg-sky-500 text-xs font-bold text-white shadow">
        {n}
      </span>,
    ]),
  )
}
