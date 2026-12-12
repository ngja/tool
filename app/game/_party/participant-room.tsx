"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Check, Gamepad2, Monitor, Send, Timer, Trophy } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { cn } from "@/lib/utils"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import { useRoomEvents, useWakeLock } from "@/lib/buzzer/hooks"
import { parseAnswer } from "@/lib/game/cube-count"
import { describePartyError, partyApi, isGoneError } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { formatDiff } from "@/lib/game/party/logic"
import type { PartyEvent, PartyMyView, PartyRound } from "@/lib/game/party/types"
import { difficultyLabel, type PartyGameAdapter } from "./adapter"
import { NameDialog, PARTY_NAME_KEY } from "./name-dialog"
import { StageOverlay } from "./stage-overlay"

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">{children}</div>
}

/** 참여자 화면(휴대폰): 이름 입력, 문제 보기(설정에 따라), 답 제출, 결과와 순위 */
export function PartyParticipantPage<P>({ adapter, code: rawCode }: { adapter: PartyGameAdapter<P>; code: string }) {
  const code = rawCode.toUpperCase()
  const api = useMemo(() => partyApi("participant"), [])

  const [view, setView] = useState<PartyMyView | null>(null)
  const [fatal, setFatal] = useState("")
  const [notice, setNotice] = useState("")
  const [joinError, setJoinError] = useState("")
  const [joining, setJoining] = useState(false)
  const [savedName] = useState(() => (typeof window === "undefined" ? "" : localStorage.getItem(PARTY_NAME_KEY) ?? ""))

  const handleLoadError = useCallback((e: unknown) => {
    if (isGoneError(e)) setFatal(describePartyError(e))
    else setNotice(describePartyError(e))
  }, [])

  const refresh = useCallback(async () => {
    try {
      setView(await api.getMyView(code))
      setNotice("")
    } catch (e) {
      handleLoadError(e)
    }
  }, [api, code, handleLoadError])

  // 첫 로딩: 일시적 오류면 3초마다 다시 시도한다
  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      api
        .getMyView(code)
        .then((v) => {
          if (cancelled) return
          setView(v)
          setNotice("")
        })
        .catch((e) => {
          if (cancelled) return
          handleLoadError(e)
          if (!isGoneError(e)) timer = setTimeout(load, 3000)
        })
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [api, code, handleLoadError])

  const sameGame = !view || view.game === adapter.id
  const joined = !!view?.joined && sameGame && !fatal // 방이 닫히거나 없어지면 화면 켜짐·실시간·폴링을 모두 멈춘다
  useWakeLock(joined)

  const onEvent = useCallback(
    (event: PartyEvent) => {
      // 새 문제는 바로, 나머지는 사람마다 조금씩 흩어서 다시 읽는다(동시 조회 몰림 방지)
      const delay = event.kind === "resync" || event.kind === "round_opened" ? 0 : Math.random() * 400
      setTimeout(() => void refresh(), delay)
    },
    [refresh],
  )
  const { connected } = useRoomEvents<PartyEvent>("participant", code, onEvent, joined, null, "party")

  // 실시간 채널이 끊겨 있는 동안에는 5초마다 직접 다시 읽는다
  useEffect(() => {
    if (!joined || connected) return
    const id = setInterval(() => void refresh(), 5000)
    return () => clearInterval(id)
  }, [joined, connected, refresh])

  const round = view?.round ?? null
  const seconds = useRemainingSeconds(round && !round.revealed ? round.remaining_ms : null)
  const expired = !!round && !round.revealed && (round.closed || seconds === 0)

  // 마감이 지났는데 진행자 화면이 공개하지 못하면(자리 비움 등) 참여자가 대신 공개를 요청한다
  useEffect(() => {
    if (!expired || !round?.id || round.remaining_ms === null) return
    const timer = setTimeout(() => {
      api
        .reveal(code)
        .catch(() => {})
        .finally(() => void refresh())
    }, 3000 + Math.random() * 3000)
    return () => clearTimeout(timer)
  }, [expired, round?.id, round?.remaining_ms, api, code, refresh])

  // 공개되는 순간 맞혔으면 축하(문제마다 한 번)
  const celebratedRef = useRef<string | null>(null)
  const wonRoundId = round?.revealed && view?.my_answer?.correct ? round.id : null
  useEffect(() => {
    if (!wonRoundId || celebratedRef.current === wonRoundId) return
    celebratedRef.current = wonRoundId
    triggerRandomConfetti()
  }, [wonRoundId])

  const puzzle = useMemo(() => (round ? adapter.parse(round.puzzle) : null), [round, adapter])

  const handleJoin = async (name: string) => {
    setJoining(true)
    setJoinError("")
    try {
      await api.joinRoom(code, name)
      localStorage.setItem(PARTY_NAME_KEY, name)
      await refresh()
    } catch (e) {
      setJoinError(describePartyError(e))
    } finally {
      setJoining(false)
    }
  }

  const lobby = (
    <Button asChild variant="outline">
      <Link href={adapter.basePath}>{adapter.name}로 가기</Link>
    </Button>
  )

  if (fatal) {
    return (
      <Centered>
        <p className="text-lg">{fatal}</p>
        {lobby}
      </Centered>
    )
  }

  if (!view) {
    return (
      <Centered>
        <p className="text-muted-foreground">방에 연결하는 중...</p>
        {notice && (
          <>
            <p className="text-sm text-destructive" role="alert">
              {notice} 자동으로 다시 시도합니다.
            </p>
            <Button variant="outline" size="sm" onClick={() => void refresh()}>
              지금 다시 시도
            </Button>
          </>
        )}
      </Centered>
    )
  }

  if (!sameGame) {
    return (
      <Centered>
        <p className="text-lg">다른 게임의 방이에요. 진행자에게 받은 링크로 다시 들어와 주세요.</p>
        {lobby}
      </Centered>
    )
  }

  if (view.kicked) {
    return (
      <Centered>
        <p className="text-lg">진행자가 방에서 내보냈습니다</p>
        {lobby}
      </Centered>
    )
  }

  const Board = adapter.Board
  const Solution = adapter.Solution

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-3 sm:p-6">
      <NameDialog open={!view.joined} gameName={adapter.name} defaultName={savedName} error={joinError} pending={joining} onSubmit={handleJoin} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Gamepad2 className="h-5 w-5 text-primary" />
          <span className="font-semibold">{view.participant?.name ?? "참여자"}</span>
          <Badge variant="outline" className="font-mono">
            {code}
          </Badge>
        </div>
        {view.participant && (
          <Badge variant="secondary" className="gap-1">
            <Trophy className="h-3.5 w-3.5" />
            {view.participant.score}점
          </Badge>
        )}
      </div>

      {notice && (
        <p className="text-center text-sm text-destructive" role="alert">
          {notice}
        </p>
      )}

      {!round ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">진행자가 문제를 내면 시작해요</CardContent>
        </Card>
      ) : puzzle ? (
        <Board puzzle={puzzle} className="aspect-square w-full">
          <StageOverlay
            round={round.number}
            difficulty={difficultyLabel(adapter, round.difficulty)}
            seconds={round.revealed ? null : seconds}
            answer={round.answer}
            waiting={expired}
          />
        </Board>
      ) : (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <Monitor className="size-10 text-muted-foreground" />
            <p className="font-semibold">{adapter.hiddenPuzzleHint}</p>
            <p className="text-sm text-muted-foreground">Round {round.number}</p>
            {seconds !== null && !round.revealed && (
              <p className={cn("flex items-center gap-1.5 font-mono text-4xl font-bold tabular-nums", seconds <= 5 && "text-rose-500")}>
                <Timer className="size-7" />
                {seconds}
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {round && !round.revealed && (
        <AnswerForm
          key={round.id}
          round={round}
          expired={expired}
          placeholder={adapter.answerPlaceholder}
          submitted={view.my_answer?.value ?? null}
          progress={`${view.submitted_count} / ${view.participant_count}명 제출`}
          onSubmit={async (value) => {
            // 실패(방이 닫힘 등)해도 다시 불러와 화면을 서버 상태에 맞춘다
            const res = await api.submitAnswer(round.id, value).finally(() => void refresh())
            if (res.ok) setView((v) => (v ? { ...v, my_answer: { value: res.value, picks: null, correct: null, points: null } } : v))
            return res.ok ? null : res.reason === "closed" ? "마감되어 답을 낼 수 없어요" : "다시 시도해 주세요"
          }}
        />
      )}

      {round?.revealed && round.answer !== null && <ResultCard view={view} answer={round.answer} />}
      {round?.revealed && puzzle && <Solution puzzle={puzzle} />}
      {view.standings && view.standings.length > 0 && round?.revealed && <Standings standings={view.standings} me={view.participant?.name} />}
    </div>
  )
}

function AnswerForm({
  round,
  expired,
  placeholder,
  submitted,
  progress,
  onSubmit,
}: {
  round: PartyRound
  expired: boolean
  placeholder: string
  submitted: number | null
  progress: string
  onSubmit: (value: number) => Promise<string | null>
}) {
  const [draft, setDraft] = useState(submitted === null ? "" : String(submitted))
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const value = parseAnswer(draft)
  const closed = expired || round.closed
  const unchanged = submitted !== null && value === submitted

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (value === null || closed || pending) return
    setPending(true)
    setError("")
    try {
      const err = await onSubmit(value)
      if (err) setError(err)
    } catch (err) {
      setError(describePartyError(err))
    } finally {
      setPending(false)
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-6">
        <form onSubmit={submit} className="flex gap-2">
          <Input
            inputMode="numeric"
            autoComplete="off"
            placeholder={placeholder}
            value={draft}
            onChange={(e) => setDraft(e.target.value.replace(/[^\d]/g, "").slice(0, 4))}
            disabled={closed}
            className="h-14 text-center font-mono text-2xl tabular-nums"
            aria-label={placeholder}
          />
          <Button type="submit" size="lg" className="h-14 px-5" disabled={value === null || closed || pending || unchanged}>
            <Send />
            {submitted === null ? "제출" : "수정"}
          </Button>
        </form>
        <div className="flex items-center justify-between text-sm">
          <span className={cn(submitted !== null ? "flex items-center gap-1 text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>
            {submitted !== null ? (
              <>
                <Check className="size-4" />
                {submitted}개로 제출했어요{!closed && " · 마감 전까지 고칠 수 있어요"}
              </>
            ) : closed ? (
              "마감되었어요"
            ) : (
              "답을 입력하고 제출하세요"
            )}
          </span>
          <span className="text-muted-foreground">{progress}</span>
        </div>
        {error && <p className="text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  )
}

function ResultCard({ view, answer }: { view: PartyMyView; answer: number }) {
  const mine = view.my_answer
  const correctNames = (view.results ?? []).filter((r) => r.correct).map((r) => r.name)
  return (
    <Card>
      <CardContent className="space-y-4 pt-6 text-center">
        <div>
          <p className="text-sm text-muted-foreground">정답</p>
          <p className="font-mono text-5xl font-bold tabular-nums">{answer}개</p>
        </div>
        {mine ? (
          mine.correct ? (
            <p className="text-xl font-bold text-emerald-600 dark:text-emerald-400">정답! +1점</p>
          ) : (
            <p className="text-lg">
              내 답 <span className="font-mono font-semibold">{mine.value}</span>{" "}
              <span className="text-rose-600 dark:text-rose-400">({formatDiff(mine.value, answer)})</span>
            </p>
          )
        ) : (
          <p className="text-muted-foreground">이번 문제에 답을 내지 않았어요</p>
        )}
        <p className="text-sm text-muted-foreground">
          {correctNames.length > 0 ? `맞힌 사람 ${correctNames.length}명: ${correctNames.join(", ")}` : "맞힌 사람이 없어요"}
        </p>
      </CardContent>
    </Card>
  )
}

function Standings({ standings, me }: { standings: { name: string; score: number }[]; me?: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">점수</CardTitle>
      </CardHeader>
      <CardContent>
        <ol className="space-y-1">
          {standings.slice(0, 10).map((s, i) => (
            <li key={s.name} className={cn("flex items-center justify-between rounded-md px-3 py-1.5 text-sm", s.name === me ? "bg-primary/10 font-semibold" : "bg-muted/50")}>
              <span>
                <span className="mr-2 font-mono text-muted-foreground">{i + 1}</span>
                {s.name}
              </span>
              <span className="tabular-nums">{s.score}점</span>
            </li>
          ))}
        </ol>
      </CardContent>
    </Card>
  )
}
