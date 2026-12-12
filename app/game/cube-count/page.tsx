"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Check, Copy, Eye, Maximize2, QrCode, RotateCcw, Shuffle, UserPlus, X } from "lucide-react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import {
  DIFFICULTIES,
  DIFFICULTY_ORDER,
  generatePile,
  parseAnswer,
  pileKey,
  type CubePile,
  type Difficulty,
} from "@/lib/game/cube-count"
import { copyText } from "./_components/copy-row"
import { CubeStage } from "./_components/cube-stage"
import { OnlineCard } from "./_components/online-card"
import { SolutionCard } from "./_components/solution-card"
import { StageOverlay } from "./_components/stage-overlay"

const STORAGE_KEY = "game-cube-count"
const SOLO = "solo"
const MAX_PLAYERS = 20

type Speed = "slow" | "normal" | "fast"
const SPEEDS: Record<Speed, { label: string; value: number }> = {
  slow: { label: "느리게", value: 0.22 },
  normal: { label: "보통", value: 0.4 },
  fast: { label: "빠르게", value: 0.7 },
}
const TIME_LIMITS = [0, 15, 30, 60]

type Phase = "ready" | "playing" | "revealed"
type Player = { id: string; name: string; score: number }
type Saved = { players: Player[]; difficulty: Difficulty; timeLimit: number; speed: Speed }

const newId = () => Math.random().toString(36).slice(2, 10)

function loadSaved(raw: string | null): Partial<Saved> {
  if (!raw) return {}
  try {
    const data = JSON.parse(raw) as Partial<Saved>
    const out: Partial<Saved> = {}
    if (Array.isArray(data.players)) {
      out.players = data.players
        .filter((p) => p && typeof p.name === "string")
        .map((p) => ({ id: typeof p.id === "string" ? p.id : newId(), name: p.name, score: Number(p.score) || 0 }))
        .slice(0, MAX_PLAYERS)
    }
    if (data.difficulty && data.difficulty in DIFFICULTIES) out.difficulty = data.difficulty
    if (typeof data.timeLimit === "number" && TIME_LIMITS.includes(data.timeLimit)) out.timeLimit = data.timeLimit
    if (data.speed && data.speed in SPEEDS) out.speed = data.speed
    return out
  } catch {
    return {}
  }
}

export default function CubeCountPage() {
  const [difficulty, setDifficulty] = useState<Difficulty>("normal")
  const [timeLimit, setTimeLimit] = useState(30)
  const [speed, setSpeed] = useState<Speed>("normal")
  const [players, setPlayers] = useState<Player[]>([])
  const [loaded, setLoaded] = useState(false)

  const [pile, setPile] = useState<CubePile | null>(null)
  const [pileDifficulty, setPileDifficulty] = useState<Difficulty>("normal")
  const [phase, setPhase] = useState<Phase>("ready")
  const [round, setRound] = useState(0)
  const [deadline, setDeadline] = useState<number | null>(null)
  const [remaining, setRemaining] = useState(0)
  const [answers, setAnswers] = useState<Record<string, string>>({})
  const [hideAnswers, setHideAnswers] = useState(false)
  const [newName, setNewName] = useState("")
  const [focus, setFocus] = useState(false)
  const [pageUrl, setPageUrl] = useState("")
  const [stageQr, setStageQr] = useState(false)
  const [copied, setCopied] = useState(false)
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({})

  // 서버 렌더와 맞추기 위해 저장된 설정은 마운트 후에 불러온다(외부 저장소와의 1회 동기화)
  useEffect(() => {
    const saved = loadSaved(localStorage.getItem(STORAGE_KEY))
    /* eslint-disable react-hooks/set-state-in-effect */
    if (saved.players) setPlayers(saved.players)
    if (saved.difficulty) setDifficulty(saved.difficulty)
    if (saved.timeLimit !== undefined) setTimeLimit(saved.timeLimit)
    if (saved.speed) setSpeed(saved.speed)
    setPageUrl(window.location.origin + window.location.pathname)
    setLoaded(true)
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [])

  useEffect(() => {
    if (!loaded) return
    const data: Saved = { players, difficulty, timeLimit, speed }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data))
  }, [players, difficulty, timeLimit, speed, loaded])

  // 크게 보기는 Esc 로 닫는다
  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocus(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [focus])

  const answerKeys = useMemo(() => (players.length > 0 ? players.map((p) => p.id) : [SOLO]), [players])

  const newPuzzle = () => {
    setPile((prev) => generatePile(difficulty, Math.random, prev ? pileKey(prev) : undefined))
    setPileDifficulty(difficulty)
    setRound((r) => r + 1)
    setAnswers({})
    setPhase("playing")
    setDeadline(timeLimit > 0 ? Date.now() + timeLimit * 1000 : null)
    setRemaining(timeLimit)
  }

  const reveal = useCallback(() => {
    if (phase !== "playing" || !pile) return
    setPhase("revealed")
    setDeadline(null)
    const correct = (key: string) => parseAnswer(answers[key]) === pile.total
    if (players.length > 0) {
      setPlayers((list) => list.map((p) => (correct(p.id) ? { ...p, score: p.score + 1 } : p)))
      if (players.some((p) => correct(p.id))) triggerRandomConfetti()
    } else if (correct(SOLO)) {
      triggerRandomConfetti()
    }
  }, [phase, pile, answers, players])

  // 제한 시간이 끝나면 바로 정답을 공개한다
  useEffect(() => {
    if (phase !== "playing" || deadline === null) return
    const id = setInterval(() => {
      const left = Math.max(0, Math.ceil((deadline - Date.now()) / 1000))
      setRemaining(left)
      if (left <= 0) reveal()
    }, 200)
    return () => clearInterval(id)
  }, [phase, deadline, reveal])

  const addPlayer = () => {
    const name = newName.trim()
    if (!name || players.length >= MAX_PLAYERS) return
    setPlayers((list) => [...list, { id: newId(), name, score: 0 }])
    setNewName("")
  }

  const removePlayer = (id: string) => setPlayers((list) => list.filter((p) => p.id !== id))
  const resetScores = () => setPlayers((list) => list.map((p) => ({ ...p, score: 0 })))

  const onAnswerKey = (e: React.KeyboardEvent<HTMLInputElement>, key: string) => {
    if (e.key !== "Enter") return
    e.preventDefault()
    if (key === SOLO) return reveal()
    const i = answerKeys.indexOf(key)
    const next = answerKeys[i + 1]
    if (next) inputRefs.current[next]?.focus()
    else e.currentTarget.blur()
  }

  const results = useMemo(() => {
    if (phase !== "revealed" || !pile) return {}
    const out: Record<string, { answer: number | null; diff: number | null }> = {}
    for (const key of answerKeys) {
      const answer = parseAnswer(answers[key])
      out[key] = { answer, diff: answer === null ? null : answer - pile.total }
    }
    return out
  }, [phase, pile, answers, answerKeys])

  const answeredCount = answerKeys.filter((k) => parseAnswer(answers[k]) !== null).length
  const leaders = useMemo(() => {
    const best = Math.max(0, ...players.map((p) => p.score))
    return best > 0 ? new Set(players.filter((p) => p.score === best).map((p) => p.id)) : new Set<string>()
  }, [players])

  const timeUp = phase === "revealed" && timeLimit > 0 && remaining === 0

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Cube Count</h1>
        <p className="text-muted-foreground">천천히 회전하는 큐브 더미를 보고 큐브가 모두 몇 개인지 맞혀 보세요</p>
      </div>

      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border px-4 py-3">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">난이도</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={difficulty} onValueChange={(v) => v && setDifficulty(v as Difficulty)}>
            {DIFFICULTY_ORDER.map((d) => (
              <ToggleGroupItem key={d} value={d} className="px-3.5 font-semibold">
                {DIFFICULTIES[d].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">제한 시간</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={String(timeLimit)} onValueChange={(v) => v && setTimeLimit(Number(v))}>
            {TIME_LIMITS.map((t) => (
              <ToggleGroupItem key={t} value={String(t)} className="px-2.5">
                {t === 0 ? "없음" : `${t}초`}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">회전</span>
          <ToggleGroup type="single" variant="outline" size="sm" value={speed} onValueChange={(v) => v && setSpeed(v as Speed)}>
            {(Object.keys(SPEEDS) as Speed[]).map((s) => (
              <ToggleGroupItem key={s} value={s} className="px-2.5">
                {SPEEDS[s].label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="lg" onClick={() => setFocus(true)}>
            <Maximize2 />
            크게 보기
          </Button>
          <Button size="lg" onClick={newPuzzle}>
            <Shuffle />
            {round === 0 ? "문제 내기" : "새 문제"}
          </Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        {/* 크게 보기에서도 같은 판(캔버스)을 그대로 쓰도록, 감싸는 상자만 화면 전체로 바꾼다 */}
        <div
          className={cn(focus && "fixed inset-0 z-[60] flex flex-col bg-[#0b1220] text-white")}
          role={focus ? "dialog" : undefined}
          aria-modal={focus ? true : undefined}
          aria-label={focus ? "큐브 세기 크게 보기" : undefined}
        >
          {focus && (
            <div className="flex h-14 shrink-0 items-center gap-3 px-4">
              <span className="font-semibold">Cube Count</span>
              <div className="ml-auto flex items-center gap-2">
                <Button
                  variant="ghost"
                  className={cn("text-white hover:bg-white/10 hover:text-white", stageQr && "bg-white/15")}
                  onClick={() => setStageQr((v) => !v)}
                  aria-pressed={stageQr}
                >
                  <QrCode />
                  QR
                </Button>
                {phase === "playing" && (
                  <Button variant="secondary" onClick={reveal}>
                    <Eye />
                    정답 공개
                  </Button>
                )}
                <Button variant="secondary" onClick={newPuzzle}>
                  <Shuffle />
                  {round === 0 ? "문제 내기" : "새 문제"}
                </Button>
                <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setFocus(false)} aria-label="크게 보기 닫기">
                  <X />
                </Button>
              </div>
            </div>
          )}
          <CubeStage pile={pile} speed={SPEEDS[speed].value} className={focus ? "mx-4 mb-4 min-h-0 flex-1" : "aspect-[4/3] w-full"}>
            <StageOverlay
              round={round}
              difficulty={round > 0 ? pileDifficulty : null}
              seconds={phase === "playing" && deadline !== null ? remaining : null}
              total={phase === "revealed" && pile ? pile.total : null}
              timeUp={timeUp}
            />
            {phase === "ready" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 p-6 text-center">
                <p className="text-lg font-semibold sm:text-xl">큐브가 모두 몇 개일까요?</p>
                <p className="max-w-sm text-sm text-white/60">난이도를 고르고 문제를 내면 새로운 큐브 더미가 나타나 천천히 회전해요</p>
                <Button size="lg" variant="secondary" onClick={newPuzzle}>
                  <Shuffle />
                  문제 내기
                </Button>
              </div>
            )}
            {focus && stageQr && pageUrl && (
              <div className="absolute bottom-4 right-4 flex flex-col items-center gap-1.5 rounded-xl bg-white p-2.5 text-xs font-medium text-slate-700 shadow-lg">
                <QRCodeSVG value={pageUrl} size={128} marginSize={0} aria-label="페이지 접속 QR 코드" />
                접속 QR
              </div>
            )}
          </CubeStage>
        </div>

        <div className="space-y-6">
          <OnlineCard />

          <Card>
            <CardHeader>
              <CardTitle>답 입력</CardTitle>
              <CardDescription>
                {players.length === 0 ? "참가자를 추가하면 여러 명이 함께 맞히고 점수를 모을 수 있어요" : `${answeredCount} / ${players.length}명 입력`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {players.length === 0 ? (
                <div className="flex gap-2">
                  <Input
                    ref={(el) => {
                      inputRefs.current[SOLO] = el
                    }}
                    inputMode="numeric"
                    placeholder="큐브 개수"
                    value={answers[SOLO] ?? ""}
                    onChange={(e) => setAnswers((a) => ({ ...a, [SOLO]: e.target.value }))}
                    onKeyDown={(e) => onAnswerKey(e, SOLO)}
                    disabled={phase !== "playing"}
                    className="text-lg"
                    aria-label="내 답"
                  />
                  <Button onClick={reveal} disabled={phase !== "playing"}>
                    <Eye />
                    정답 공개
                  </Button>
                </div>
              ) : (
                <ul className="space-y-2">
                  {players.map((p) => {
                    const res = results[p.id]
                    return (
                      <li key={p.id} className="flex items-center gap-2">
                        <span className={cn("min-w-0 flex-1 truncate font-medium", leaders.has(p.id) && "text-amber-600 dark:text-amber-400")} title={p.name}>
                          {p.name}
                        </span>
                        <span className="w-10 text-right text-sm tabular-nums text-muted-foreground">{p.score}점</span>
                        {res ? (
                          <ResultBadge answer={res.answer} diff={res.diff} />
                        ) : (
                          <Input
                            ref={(el) => {
                              inputRefs.current[p.id] = el
                            }}
                            type={hideAnswers ? "password" : "text"}
                            inputMode="numeric"
                            autoComplete="off"
                            placeholder="답"
                            value={answers[p.id] ?? ""}
                            onChange={(e) => setAnswers((a) => ({ ...a, [p.id]: e.target.value }))}
                            onKeyDown={(e) => onAnswerKey(e, p.id)}
                            disabled={phase !== "playing"}
                            className="h-9 w-24 text-right tabular-nums"
                            aria-label={`${p.name}의 답`}
                          />
                        )}
                        <Button
                          variant="ghost"
                          size="icon"
                          className="size-8 text-muted-foreground"
                          onClick={() => removePlayer(p.id)}
                          disabled={phase === "playing"}
                          aria-label={`${p.name} 삭제`}
                        >
                          <X />
                        </Button>
                      </li>
                    )
                  })}
                </ul>
              )}

              {players.length > 0 && (
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Switch id="hide-answers" checked={hideAnswers} onCheckedChange={setHideAnswers} />
                    <Label htmlFor="hide-answers" className="text-sm font-normal">
                      답 가리기
                    </Label>
                  </div>
                  <Button onClick={reveal} disabled={phase !== "playing"}>
                    <Eye />
                    정답 공개
                  </Button>
                </div>
              )}

              <div className="space-y-2 border-t pt-4">
                <div className="flex gap-2">
                  <Input
                    placeholder="참가자 이름"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.nativeEvent.isComposing) addPlayer()
                    }}
                    disabled={phase === "playing" || players.length >= MAX_PLAYERS}
                    maxLength={20}
                  />
                  <Button variant="outline" onClick={addPlayer} disabled={!newName.trim() || phase === "playing" || players.length >= MAX_PLAYERS}>
                    <UserPlus />
                    추가
                  </Button>
                </div>
                {phase === "playing" && <p className="text-xs text-muted-foreground">문제를 푸는 동안에는 참가자를 바꿀 수 없어요</p>}
                {players.some((p) => p.score > 0) && (
                  <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={resetScores} disabled={phase === "playing"}>
                    <RotateCcw />
                    점수 초기화
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>

          {phase === "revealed" && pile && <SolutionCard pile={pile} />}

          <Card>
            <CardHeader>
              <CardTitle>QR로 접속</CardTitle>
              <CardDescription>휴대폰 카메라로 찍으면 이 페이지가 열려요</CardDescription>
            </CardHeader>
            <CardContent className="flex flex-col items-center gap-3">
              <div className="flex size-[184px] items-center justify-center rounded-xl bg-white p-3">
                {pageUrl && <QRCodeSVG value={pageUrl} size={160} marginSize={0} aria-label="페이지 접속 QR 코드" />}
              </div>
              <div className="flex w-full items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-2 py-1.5 text-xs" title={pageUrl}>
                  {pageUrl}
                </code>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!pageUrl}
                  onClick={async () => {
                    await copyText(pageUrl)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                  }}
                >
                  {copied ? <Check /> : <Copy />}
                  {copied ? "복사됨" : "링크 복사"}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>게임 방법</CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>난이도를 고르고 문제를 내면 매번 새로운 모양의 큐브 더미가 나타나 천천히 회전해요. 난이도(하·중·상·최상)가 높을수록 큐브가 많아져요. 최상은 큐브가 아주 많은 대신 대칭으로 쌓여 있어서, 쌓는 규칙만 알면 생각보다 쉽게 셀 수 있어요.</li>
            <li>큐브는 모두 같은 크기이고 바닥이나 다른 큐브 위에만 놓여 있어요. 공중에 뜬 큐브는 없으니, 위에 보이는 큐브 아래는 끝까지 큐브로 채워져 있어요.</li>
            <li>참가자마다 답을 입력하고 정답을 공개하면 맞힌 사람이 1점을 얻어요. 제한 시간이 있으면 시간이 끝나는 순간 자동으로 공개돼요.</li>
            <li>여럿이 한 화면을 볼 때는 &lsquo;크게 보기&rsquo;로 판만 크게 띄우고, 답은 각자 종이에 적어도 좋아요.</li>
          </ol>
        </CardContent>
      </Card>
    </div>
  )
}

function ResultBadge({ answer, diff }: { answer: number | null; diff: number | null }) {
  if (answer === null) return <span className="w-24 text-right text-sm text-muted-foreground">무응답</span>
  if (diff === 0)
    return (
      <span className="inline-flex w-24 items-center justify-end gap-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
        <Check className="size-4" />
        {answer}
      </span>
    )
  return (
    <span className="w-24 text-right text-sm tabular-nums">
      <span className="text-muted-foreground line-through">{answer}</span>{" "}
      <span className="text-rose-600 dark:text-rose-400">({diff! > 0 ? `+${diff}` : diff})</span>
    </span>
  )
}
