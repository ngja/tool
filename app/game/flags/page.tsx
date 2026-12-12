"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import { Check, Eye, Maximize2, Play, RotateCcw, Square, Trophy, UserPlus, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import {
  FLAG_DIFFICULTIES,
  FLAG_DIFFICULTY_ORDER,
  flagName,
  generateFlagRound,
  nextStage,
  pickOrder,
  REGULAR_ROUNDS,
  regularTotals,
  scorePicks,
  type FlagDifficulty,
  type FlagRound,
  type NextStage,
  type PlayedRound,
} from "@/lib/game/flag-memory"
import { OnlineCard } from "../_party/online-card"
import { FlagGrid, PickCell, RevealCell } from "./_components/flag-board"
import { FlagImage, preloadFlags } from "./_components/flag-image"

const STORAGE_KEY = "game-flags"
const SOLO = "solo"
const MAX_PLAYERS = 20
const COUNTDOWN = 3

type Player = { id: string; name: string }
type Saved = { players: Player[]; difficulty: FlagDifficulty; confusing: boolean }
type Phase = "setup" | "ready" | "memorize" | "wait" | "pass" | "pick" | "reveal" | "final"
type RoundStage = Extract<NextStage, { kind: "round" }>

/** 외우기 화면의 한 장면: 3-2-1, 국기(반복 사이에 쉬지 않고 이어서) */
type Frame = { kind: "count"; n: number } | { kind: "flag"; code: string; lap: number; index: number }

const newId = () => Math.random().toString(36).slice(2, 10)

function buildFrames(round: FlagRound, repeats: number): Frame[] {
  const frames: Frame[] = []
  for (let n = COUNTDOWN; n >= 1; n--) frames.push({ kind: "count", n })
  for (let lap = 1; lap <= repeats; lap++) {
    round.shown.forEach((code, index) => frames.push({ kind: "flag", code, lap, index }))
  }
  return frames
}

export default function FlagMemoryPage() {
  const [players, setPlayers] = useState<Player[]>([])
  const [difficulty, setDifficulty] = useState<FlagDifficulty>("normal")
  const [confusing, setConfusing] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [newName, setNewName] = useState("")

  // 경기 상태
  const [phase, setPhase] = useState<Phase>("setup")
  const [matchPlayers, setMatchPlayers] = useState<Player[]>([])
  const [matchDifficulty, setMatchDifficulty] = useState<FlagDifficulty>("normal")
  const [matchConfusing, setMatchConfusing] = useState(false)
  const [history, setHistory] = useState<PlayedRound[]>([])
  const [stage, setStage] = useState<RoundStage | null>(null)
  const [round, setRound] = useState<FlagRound | null>(null)
  const [used, setUsed] = useState<string[]>([])
  const [preloaded, setPreloaded] = useState(false)
  const [frame, setFrame] = useState(0)
  const [waitLeft, setWaitLeft] = useState(0)
  const [order, setOrder] = useState<string[]>([])
  const [pickerIndex, setPickerIndex] = useState(0)
  const [selection, setSelection] = useState<string[]>([])
  const [picks, setPicks] = useState<Record<string, string[]>>({})
  const [focus, setFocus] = useState(false)

  // 서버 렌더와 맞추기 위해 저장된 설정은 마운트 후에 불러온다(외부 저장소와의 1회 동기화)
  useEffect(() => {
    try {
      const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<Saved>
      /* eslint-disable react-hooks/set-state-in-effect */
      if (Array.isArray(data.players)) setPlayers(data.players.filter((p) => p && typeof p.name === "string" && typeof p.id === "string").slice(0, MAX_PLAYERS))
      if (data.difficulty && data.difficulty in FLAG_DIFFICULTIES) setDifficulty(data.difficulty)
      if (typeof data.confusing === "boolean") setConfusing(data.confusing)
    } catch {
      // 저장된 값이 망가졌으면 기본값으로 시작
    }
    setLoaded(true)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [])

  useEffect(() => {
    if (loaded) localStorage.setItem(STORAGE_KEY, JSON.stringify({ players, difficulty, confusing } satisfies Saved))
  }, [players, difficulty, confusing, loaded])

  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFocus(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [focus])

  const config = FLAG_DIFFICULTIES[matchDifficulty]
  const ids = useMemo(() => matchPlayers.map((p) => p.id), [matchPlayers])
  const nameOf = useCallback((id: string) => matchPlayers.find((p) => p.id === id)?.name ?? "", [matchPlayers])
  const solo = matchPlayers.length === 1 && matchPlayers[0].id === SOLO
  const frames = useMemo(() => (round ? buildFrames(round, config.repeats) : []), [round, config.repeats])

  /** 다음 라운드를 준비한다(국기를 고르고 그림을 미리 받는다) */
  const prepareRound = useCallback(
    (next: RoundStage, usedCodes: string[], diff: FlagDifficulty, withConfusers: boolean, roundIndex: number) => {
      const r = generateFlagRound(diff, Math.random, usedCodes, { confusing: withConfusers })
      setStage(next)
      setRound(r)
      setUsed([...usedCodes, ...r.shown, ...r.grid])
      setOrder(pickOrder(next.participants, roundIndex))
      setPickerIndex(0)
      setPicks({})
      setSelection([])
      setFrame(0)
      setPreloaded(false)
      setPhase("ready")
      void preloadFlags(r.grid).then(() => setPreloaded(true))
    },
    [],
  )

  const startMatch = () => {
    const list = players.length > 0 ? players : [{ id: SOLO, name: "나" }]
    setMatchPlayers(list)
    setMatchDifficulty(difficulty)
    setMatchConfusing(confusing)
    setHistory([])
    prepareRound({ kind: "round", participants: list.map((p) => p.id), overtime: false, number: 1 }, [], difficulty, confusing, 0)
  }

  const stopMatch = () => {
    setPhase("setup")
    setFocus(false)
    setRound(null)
    setStage(null)
  }

  // 외우기: 장면마다 정해진 시간만큼 보여 주고 다음 장면으로
  useEffect(() => {
    if (phase !== "memorize") return
    if (frame >= frames.length) {
      setWaitLeft(config.waitSec) // eslint-disable-line react-hooks/set-state-in-effect -- 장면이 끝나면 대기로 넘어간다
      setPhase("wait")
      return
    }
    const f = frames[frame]
    const ms = f.kind === "flag" ? config.intervalMs : 1000
    const id = setTimeout(() => setFrame((i) => i + 1), ms)
    return () => clearTimeout(id)
  }, [phase, frame, frames, config])

  // 대기: 초를 세고, 끝나면 고르기(여럿이면 넘겨주기 화면)
  useEffect(() => {
    if (phase !== "wait") return
    if (waitLeft <= 0) {
      setPhase(solo ? "pick" : "pass") // eslint-disable-line react-hooks/set-state-in-effect -- 대기가 끝나면 고르기로 넘어간다
      return
    }
    const id = setTimeout(() => setWaitLeft((s) => s - 1), 1000)
    return () => clearTimeout(id)
  }, [phase, waitLeft, solo])

  const finishPick = () => {
    if (!round || !stage) return
    const picker = order[pickerIndex]
    const all = { ...picks, [picker]: selection }
    setPicks(all)
    setSelection([])
    if (pickerIndex + 1 < order.length) {
      setPickerIndex((i) => i + 1)
      setPhase("pass")
      return
    }
    const scores = Object.fromEntries(stage.participants.map((id) => [id, scorePicks(round, all[id] ?? [], config.picks)]))
    setHistory((h) => [...h, { participants: stage.participants, scores, overtime: stage.overtime }])
    setPhase("reveal")
    if (Object.values(scores).some((s) => s === Math.min(config.picks, round.shown.length))) triggerRandomConfetti()
  }

  const outcome = useMemo(() => (phase === "reveal" || phase === "final" ? nextStage(ids, history) : null), [phase, ids, history])

  const goNext = () => {
    if (!outcome) return
    if (outcome.kind === "done") setPhase("final")
    else prepareRound(outcome, used, matchDifficulty, matchConfusing, history.length)
  }

  const toggleFlag = (code: string) =>
    setSelection((s) => (s.includes(code) ? s.filter((c) => c !== code) : s.length >= config.picks ? s : [...s, code]))

  const addPlayer = () => {
    const name = newName.trim()
    if (!name || players.length >= MAX_PLAYERS || players.some((p) => p.name === name)) return
    setPlayers((list) => [...list, { id: newId(), name }])
    setNewName("")
  }

  const inMatch = phase !== "setup"
  const totals = regularTotals(ids, history)
  const roundLabel = stage ? (stage.overtime ? `연장전 ${stage.number}` : `라운드 ${stage.number} / ${REGULAR_ROUNDS}`) : ""

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Flag Memory</h1>
        <p className="text-muted-foreground">만국기 · 1초씩 지나가는 국기들을 외웠다가, 더 많은 국기 사이에서 골라내세요</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border px-4 py-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">난이도</span>
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={inMatch ? matchDifficulty : difficulty}
            onValueChange={(v) => v && setDifficulty(v as FlagDifficulty)}
            disabled={inMatch}
          >
            {FLAG_DIFFICULTY_ORDER.map((d) => (
              <ToggleGroupItem key={d} value={d} className="px-3.5 font-semibold">
                {FLAG_DIFFICULTIES[d].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <p className="text-sm text-muted-foreground">{describe(inMatch ? matchDifficulty : difficulty)}</p>
        <div className="flex items-center gap-2">
          <Switch id="flag-confusing" checked={inMatch ? matchConfusing : confusing} onCheckedChange={setConfusing} disabled={inMatch} />
          <Label htmlFor="flag-confusing" className="text-sm font-normal">
            헷갈리는 국기 넣기
          </Label>
        </div>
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
            "relative flex min-h-[min(70vh,640px)] flex-col overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] text-white",
            focus && "fixed inset-0 z-[60] min-h-0 rounded-none",
          )}
          role={focus ? "dialog" : undefined}
          aria-modal={focus ? true : undefined}
          aria-label={focus ? "만국기 크게 보기" : undefined}
        >
          <div className="flex h-12 shrink-0 items-center gap-3 px-4 text-sm text-white/70">
            {inMatch && (
              <>
                <span className="font-semibold text-white">{roundLabel}</span>
                <span>난이도 {config.label}</span>
              </>
            )}
            {focus && (
              <Button variant="ghost" size="icon" className="ml-auto text-white hover:bg-white/10 hover:text-white" onClick={() => setFocus(false)} aria-label="크게 보기 닫기">
                <X />
              </Button>
            )}
          </div>

          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-5 px-4 pb-6">
            {phase === "setup" && (
              <div className="max-w-md space-y-4 text-center">
                <p className="text-2xl font-bold">만국기</p>
                <p className="text-white/70">{describe(difficulty)}</p>
                <p className="text-sm text-white/50">
                  {players.length === 0 ? "참가자를 추가하지 않으면 혼자 연습해요." : `${players.length}명이 차례로 고르고, 정규 ${REGULAR_ROUNDS}라운드 합계 꼴찌가 탈락해요.`}
                </p>
                <Button size="lg" variant="secondary" onClick={startMatch}>
                  <Play />
                  게임 시작
                </Button>
              </div>
            )}

            {phase === "ready" && stage && (
              <div className="max-w-md space-y-4 text-center">
                <p className="text-3xl font-bold">{roundLabel}</p>
                {stage.overtime && <p className="text-amber-300">동점자 연장전: {stage.participants.map(nameOf).join(", ")}</p>}
                <p className="text-white/70">
                  국기 {config.show}개가 {config.intervalMs / 1000}초씩 {config.repeats}번 지나가요. {config.waitSec}초 뒤 {config.rows * config.cols}개 국기판에{" "}
                  그중 {config.picks}개만 섞여 있으니 찾아서 고르세요.
                </p>
                <Button size="lg" variant="secondary" onClick={() => setPhase("memorize")} disabled={!preloaded}>
                  <Play />
                  {preloaded ? "시작" : "국기 불러오는 중..."}
                </Button>
              </div>
            )}

            {phase === "memorize" && frames[frame] && <MemorizeFrame frame={frames[frame]} total={config.show} />}

            {phase === "wait" && (
              <div className="space-y-3 text-center">
                <p className="font-mono text-8xl font-black tabular-nums">{waitLeft}</p>
                <p className="text-white/60">곧 국기판이 나와요. 머릿속으로 떠올려 보세요</p>
              </div>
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
                  <span className="text-white/70">
                    앞서 나온 국기를 고르세요 ·{" "}
                    <span className="font-mono font-semibold text-white">
                      {selection.length} / {config.picks}
                    </span>
                  </span>
                  <Button variant="secondary" onClick={finishPick}>
                    <Check />
                    선택 완료
                  </Button>
                </div>
                <FlagGrid grid={round.grid} cols={config.cols} rows={config.rows}>
                  {(code) => (
                    <PickCell
                      code={code}
                      on={selection.includes(code)}
                      dim={selection.length >= config.picks}
                      onClick={() => toggleFlag(code)}
                    />
                  )}
                </FlagGrid>
              </>
            )}

            {(phase === "reveal" || phase === "final") && round && stage && (
              <>
                <div className="flex w-full flex-wrap items-center justify-center gap-3">
                  <span className="text-white/70">
                    초록 테두리가 판에 섞여 있던 앞서 나온 국기 {round.grid.filter((c) => round.shown.includes(c)).length}개예요{!solo && " · 아래 숫자는 고른 사람 수"}
                  </span>
                  {phase === "reveal" && outcome && (
                    <Button variant="secondary" onClick={goNext}>
                      {outcome.kind === "done" ? (
                        <>
                          <Trophy />
                          최종 결과
                        </>
                      ) : (
                        <>
                          <Play />
                          {outcome.overtime ? `연장전 ${outcome.number}` : `라운드 ${outcome.number}`}
                        </>
                      )}
                    </Button>
                  )}
                </div>
                <FlagGrid grid={round.grid} cols={config.cols} rows={config.rows} withNames>
                  {(code) => {
                    const hit = round.shown.includes(code)
                    const pickedBy = stage.participants.filter((id) => picks[id]?.includes(code)).length
                    return <RevealCell code={code} hit={hit} badge={pickedBy === 0 ? null : solo ? (hit ? "✓" : "✗") : pickedBy} mine={solo && pickedBy > 0} />
                  }}
                </FlagGrid>
              </>
            )}
          </div>
        </div>

        <div className="space-y-6">
          {!inMatch && <OnlineCard game="flag" basePath="/game/flags" />}
          {inMatch ? (
            <Scoreboard
              players={matchPlayers}
              history={history}
              totals={totals}
              picks={phase === "reveal" || phase === "final" ? picks : null}
              round={round}
              stage={stage}
              final={phase === "final" && outcome?.kind === "done" ? outcome.eliminated : undefined}
              solo={solo}
              onRestart={startMatch}
            />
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
            <li>국기들이 1초 간격으로 하나씩 나타나고, 같은 순서로 쉬지 않고 3번 이어서 나와요.</li>
            <li>
              3초 뒤 더 많은 국기가 깔린 판이 나와요. 판에는 앞서 나온 국기 중 몇 개만(하 3개, 중 5개, 상 6개) 섞여 있으니 찾아서 표시해요. 그 개수까지 고를 수
              있고, 맞힌 국기 1개당 1점이에요.
            </li>
            <li>
              난이도: 하 {describeShort("easy")}, 중 {describeShort("normal")}(방송 규칙), 상 {describeShort("hard")}.
            </li>
            <li>정규 {REGULAR_ROUNDS}라운드 합계가 가장 낮은 1명이 탈락해요. 꼴찌가 동점이면 그 사람들끼리 연장전을 해서, 연장전 점수가 가장 낮은 사람이 탈락해요.</li>
            <li>한 화면으로 여럿이 할 때는 한 명씩 차례로 고르고, 고르는 동안 다른 사람은 화면을 보지 않아요.</li>
            <li>
              색 순서만 다르거나 문장·별 하나 차이인 닮은 국기는 기본으로 한 판에 같이 나오지 않아요. <b>헷갈리는 국기 넣기</b>를 켜면 외운 국기 몇 개(하 2,
              중 3, 상 4)와 닮은 국기가 함정으로 판에 섞여요. 인도네시아·모나코, 차드·루마니아처럼 사실상 똑같은 국기는 켜도 같이 나오지 않아요.
            </li>
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}

function describe(d: FlagDifficulty) {
  const c = FLAG_DIFFICULTIES[d]
  return `국기 ${c.show}개 × ${c.repeats}번 → ${c.rows}×${c.cols} 판에서 ${c.picks}개까지 고르기`
}

function describeShort(d: FlagDifficulty) {
  const c = FLAG_DIFFICULTIES[d]
  return `${c.show}개를 외워 ${c.rows}×${c.cols} 판에 섞인 ${c.picks}개 찾기`
}

function MemorizeFrame({ frame, total }: { frame: Frame; total: number }) {
  if (frame.kind === "count") return <p className="font-mono text-8xl font-black tabular-nums">{frame.n}</p>
  return (
    <div className="flex w-full flex-col items-center gap-4">
      {/* key 로 국기마다 새로 그려 같은 자리에서 바뀌는 게 눈에 띄게 한다 */}
      <div key={`${frame.lap}-${frame.index}`} className="w-full max-w-[min(80%,calc((100dvh-16rem)*4/3))] animate-in fade-in duration-150">
        <FlagImage code={frame.code} className="rounded-lg shadow-2xl ring-1 ring-white/10" />
      </div>
      <p className="font-mono text-sm text-white/50 tabular-nums">
        {frame.lap}번째 · {frame.index + 1} / {total}
      </p>
    </div>
  )
}

function Scoreboard({
  players,
  history,
  totals,
  picks,
  round,
  stage,
  final,
  solo,
  onRestart,
}: {
  players: Player[]
  history: PlayedRound[]
  totals: Record<string, number>
  picks: Record<string, string[]> | null
  round: FlagRound | null
  stage: RoundStage | null
  /** 최종 결과일 때 탈락자(없으면 null) */
  final: string | null | undefined
  solo: boolean
  onRestart: () => void
}) {
  const regular = history.filter((r) => !r.overtime)
  const overtime = history.filter((r) => r.overtime)
  const sorted = [...players].sort((a, b) => totals[b.id] - totals[a.id])
  const shown = new Set(round?.shown ?? [])

  return (
    <Card>
      <CardHeader>
        <CardTitle>{final !== undefined ? "최종 결과" : "점수"}</CardTitle>
        <CardDescription>
          {final !== undefined
            ? final
              ? `${players.find((p) => p.id === final)?.name}님이 탈락했어요`
              : `총 ${totals[SOLO] ?? 0}점`
            : `정규 ${regular.length} / ${REGULAR_ROUNDS}라운드${overtime.length > 0 ? ` · 연장전 ${overtime.length}` : ""}`}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="py-1 text-left font-normal">{solo ? "" : "이름"}</th>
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
            {sorted.map((p) => (
              <tr key={p.id} className={cn("border-t", final === p.id && "text-rose-600 dark:text-rose-400")}>
                <td className="max-w-0 truncate py-1.5 font-medium">
                  {p.name}
                  {final === p.id && (
                    <Badge variant="destructive" className="ml-1.5 px-1.5 py-0 text-[10px]">
                      탈락
                    </Badge>
                  )}
                </td>
                {Array.from({ length: REGULAR_ROUNDS }, (_, i) => (
                  <td key={i} className="py-1.5 text-center tabular-nums">
                    {regular[i]?.scores[p.id] ?? ""}
                  </td>
                ))}
                {overtime.map((r, i) => (
                  <td key={`o${i}`} className="py-1.5 text-center tabular-nums text-amber-600 dark:text-amber-400">
                    {r.scores[p.id] ?? "-"}
                  </td>
                ))}
                <td className="py-1.5 text-right font-semibold tabular-nums">{totals[p.id]}</td>
              </tr>
            ))}
          </tbody>
        </table>

        {picks && round && stage && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-xs text-muted-foreground">이번 라운드에 고른 국기</p>
            {stage.participants.map((id) => (
              <div key={id} className="space-y-1">
                {!solo && <p className="text-sm font-medium">{players.find((p) => p.id === id)?.name}</p>}
                <div className="flex flex-wrap gap-1.5">
                  {(picks[id] ?? []).length === 0 && <span className="text-xs text-muted-foreground">고른 국기 없음</span>}
                  {(picks[id] ?? []).map((code) => (
                    <span key={code} className="relative w-9" title={flagName(code)}>
                      <FlagImage code={code} className={cn("rounded-sm ring-2", shown.has(code) ? "ring-emerald-500" : "opacity-60 ring-rose-500")} />
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}

        {final !== undefined && (
          <Button className="w-full" onClick={onRestart}>
            <RotateCcw />
            같은 참가자로 다시 하기
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
