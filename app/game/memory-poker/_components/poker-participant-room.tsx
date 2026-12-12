"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Check, Gamepad2, Send, Trophy } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import { useRoomEvents, useWakeLock } from "@/lib/buzzer/hooks"
import { bestPicks, handOf, MEMORIZE_MS, PICK_COUNT } from "@/lib/game/memory-poker"
import { describePartyError, partyApi, isGoneError } from "@/lib/game/party/api"
import { startPickFetch } from "@/lib/game/party/pick-fetch"
import type { PartyEvent, PartyMyView, PartyRound, PokerPuzzle } from "@/lib/game/party/types"
import { NameDialog, PARTY_NAME_KEY } from "../../_party/name-dialog"
import { PokerBoard, SharedCards } from "./poker-board"
import { FACE_DOWN, fullRound, POKER_BASE_PATH, PokerResultList, PokerRevealBoard, PokerStandings, PokerTimeline, toPositions } from "./poker-online"

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">{children}</div>
}

/** 기억 포커 참여자 화면(휴대폰): 이름 입력, 카드 보기(설정에 따라), 두 자리 고르기, 결과 */
export function PokerParticipantPage({ code: rawCode }: { code: string }) {
  const code = rawCode.toUpperCase()
  const api = useMemo(() => partyApi("participant"), [])

  const [view, setView] = useState<PartyMyView | null>(null)
  const [fatal, setFatal] = useState("")
  const [notice, setNotice] = useState("")
  const [joinError, setJoinError] = useState("")
  const [joining, setJoining] = useState(false)
  const [savedName] = useState(() => (typeof window === "undefined" ? "" : (localStorage.getItem(PARTY_NAME_KEY) ?? "")))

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

  const sameGame = !view || view.game === "poker"
  const joined = !!view?.joined && sameGame && !fatal // 방이 닫히거나 없어지면 화면 켜짐·실시간·폴링을 모두 멈춘다
  useWakeLock(joined)

  const onEvent = useCallback(
    (event: PartyEvent) => {
      const delay = event.kind === "resync" || event.kind === "round_opened" ? 0 : Math.random() * 400
      setTimeout(() => void refresh(), delay)
    },
    [refresh],
  )
  const { connected } = useRoomEvents<PartyEvent>("participant", code, onEvent, joined, null, "party")

  useEffect(() => {
    if (!joined || connected) return
    const id = setInterval(() => void refresh(), 5000)
    return () => clearInterval(id)
  }, [joined, connected, refresh])

  const round = view?.round ?? null
  const puzzle = (round?.puzzle ?? null) as PokerPuzzle | null
  const playing = !!round && !round.revealed

  // 고르기 시간이 되면 새로 불러온다: 공유 카드를 받고, 외우던 16장은 서버가 더는 주지 않아 상태에서도 사라진다
  // (받을 때까지 다시 시도한다. 받으면 puzzle.shared 가 바뀌어 멈춘다)
  const pickMs = playing && round ? round.pick_ms : null
  const roundId = round?.id
  const hasShared = !!puzzle?.shared
  useEffect(() => {
    if (pickMs === null || hasShared) return
    return startPickFetch(pickMs, () => void refresh())
  }, [roundId, pickMs, hasShared, refresh])

  // 외우기가 시작되면 16장을 받으러 간다(서버는 안내 5초 동안엔 보내지 않는다). 받거나 고르기 시간이 되면 멈춘다
  const showPuzzle = !!view?.settings.show_puzzle
  const hasBoard = !!puzzle?.board
  useEffect(() => {
    if (pickMs === null || pickMs <= 0 || !showPuzzle || hasBoard || hasShared) return
    return startPickFetch(pickMs - MEMORIZE_MS, () => void refresh(), { delayMs: 50 + Math.random() * 200 })
  }, [roundId, pickMs, showPuzzle, hasBoard, hasShared, refresh])

  // 마감이 지났는데 진행자 화면이 공개하지 못하면 참여자가 대신 공개를 요청한다
  const expiredAt = round && playing && round.remaining_ms !== null ? round.remaining_ms : null
  useEffect(() => {
    if (expiredAt === null || !round) return
    const id = setTimeout(
      () => {
        api
          .reveal(code)
          .catch(() => {})
          .finally(() => void refresh())
      },
      Math.max(0, expiredAt) + 3000 + Math.random() * 3000,
    )
    return () => clearTimeout(id)
  }, [expiredAt, round, api, code, refresh])

  const me = view?.participant?.id ?? null
  const revealed = round?.revealed ? fullRound(puzzle) : null
  const myPicks = toPositions(view?.my_answer?.picks)
  const myHand = revealed ? handOf(revealed, myPicks) : null
  const won = (view?.my_answer?.points ?? 0) > 0

  const celebratedRef = useRef<string | null>(null)
  const winRound = revealed && won ? round!.id : null
  useEffect(() => {
    if (!winRound || celebratedRef.current === winRound) return
    celebratedRef.current = winRound
    triggerRandomConfetti()
  }, [winRound])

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
      <Link href={POKER_BASE_PATH}>기억 포커로 가기</Link>
    </Button>
  )

  if (fatal)
    return (
      <Centered>
        <p className="text-lg">{fatal}</p>
        {lobby}
      </Centered>
    )
  if (!view)
    return (
      <Centered>
        <p className="text-muted-foreground">방에 연결하는 중...</p>
        {notice && (
          <p className="text-sm text-destructive" role="alert">
            {notice} 자동으로 다시 시도합니다.
          </p>
        )}
      </Centered>
    )
  if (!sameGame)
    return (
      <Centered>
        <p className="text-lg">다른 게임의 방이에요. 진행자에게 받은 링크로 다시 들어와 주세요.</p>
        {lobby}
      </Centered>
    )
  if (view.kicked)
    return (
      <Centered>
        <p className="text-lg">진행자가 방에서 내보냈습니다</p>
        {lobby}
      </Centered>
    )

  const roundLabel = round ? `${round.number}번째 판` : ""
  const entries = (view.results ?? []).map((r) => ({ id: r.id, name: r.name, picks: r.picks, points: r.points }))

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-3 sm:p-6">
      <NameDialog open={!view.joined} gameName="기억 포커" defaultName={savedName} error={joinError} pending={joining} onSubmit={handleJoin} />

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

      {!round && (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">진행자가 판을 시작하면 카드 16장이 공개돼요</CardContent>
        </Card>
      )}

      {round && playing && (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] p-3 text-white">
          <p className="text-sm text-white/60">{roundLabel}</p>
          <PokerTimeline
            roundId={round.id}
            elapsedMs={round.elapsed_ms}
            board={puzzle?.board ?? null}
            title={roundLabel}
            hiddenHint={view.settings.show_puzzle ? "카드를 불러오는 중..." : "큰 화면의 카드를 외우세요"}
            renderPick={() =>
              puzzle?.shared ? (
                <PickForm key={round.id} round={round} shared={puzzle.shared} submitted={toPositions(view.my_answer?.picks)} api={api} onDone={refresh} />
              ) : (
                <p className="text-white/70">공유 카드를 불러오는 중...</p>
              )
            }
          />
        </div>
      )}

      {revealed && round && (
        <>
          <Card className={won ? "border-amber-500/60" : undefined}>
            <CardContent className="space-y-1 pt-6 text-center">
              <p className="text-sm text-muted-foreground">{roundLabel} 결과</p>
              <p className="text-3xl font-bold">{myHand ? myHand.label : "고르지 않았어요"}</p>
              <p className={won ? "font-semibold text-amber-600 dark:text-amber-400" : "text-muted-foreground"}>
                {view.participant_count === 1
                  ? won
                    ? "가장 좋은 패를 찾았어요! +1점"
                    : `혼자 하는 판은 가장 좋은 패(${bestPicks(revealed).hand.label})를 찾아야 1점이에요`
                  : won
                    ? "이겼어요! +1점"
                    : "이번 판은 졌어요"}
              </p>
            </CardContent>
          </Card>
          <div className="space-y-3 rounded-xl bg-[#0b1220] p-3 text-white">
            <SharedCards cards={revealed.shared} className="justify-center" />
            <PokerRevealBoard round={revealed} entries={entries} mine={myPicks} reserve="0rem" />
            <p className="text-center text-xs text-white/60">노란 테두리 = 가장 좋은 두 자리 · 숫자 = 고른 사람 수</p>
          </div>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">모두의 패</CardTitle>
            </CardHeader>
            <CardContent>
              <PokerResultList round={revealed} entries={entries} me={me} limit={20} />
            </CardContent>
          </Card>
        </>
      )}

      {view.standings && view.standings.length > 0 && round && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">순위</CardTitle>
          </CardHeader>
          <CardContent>
            <PokerStandings players={view.standings} me={me} limit={12} />
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function PickForm({
  round,
  shared,
  submitted,
  api,
  onDone,
}: {
  round: PartyRound
  shared: string[]
  submitted: number[] | null
  api: ReturnType<typeof partyApi>
  onDone: () => Promise<void>
}) {
  const [selection, setSelection] = useState<number[]>(submitted ?? [])
  const [sent, setSent] = useState<number[] | null>(submitted)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const closed = round.closed
  const unchanged = sent !== null && sent.length === selection.length && sent.every((p) => selection.includes(p))

  const toggle = (pos: number) => setSelection((s) => (s.includes(pos) ? s.filter((x) => x !== pos) : s.length >= PICK_COUNT ? s : [...s, pos]))

  const submit = async () => {
    setPending(true)
    setError("")
    try {
      const res = await api.submitPicks(round.id, selection.map(String))
      if (res.ok) setSent([...selection])
      else setError(res.reason === "closed" ? "마감되어 고를 수 없어요" : res.reason === "not_open" ? "아직 고르기 시간이 아니에요" : "다시 시도해 주세요")
    } catch (e) {
      setError(describePartyError(e))
    } finally {
      setPending(false)
      // 실패(방이 닫힘 등)해도 다시 불러와 화면을 서버 상태에 맞춘다
      void onDone()
    }
  }

  return (
    <div className="flex w-full flex-col items-center gap-3">
      <SharedCards cards={shared} />
      <div className="flex w-full items-center justify-between gap-2">
        <span className="text-sm text-white/70">
          두 자리를 고르세요 ·{" "}
          <span className="font-mono font-semibold text-white">
            {selection.length} / {PICK_COUNT}
          </span>
        </span>
        <Button size="sm" variant="secondary" onClick={submit} disabled={pending || closed || selection.length !== PICK_COUNT || unchanged}>
          {sent !== null && unchanged ? <Check /> : <Send />}
          {sent === null ? "제출" : unchanged ? "제출됨" : "다시 제출"}
        </Button>
      </div>
      <PokerBoard cards={FACE_DOWN} picked={selection} onPick={closed ? undefined : toggle} reserve="0rem" />
      {error && <p className="text-sm text-rose-300">{error}</p>}
      {sent !== null && !closed && <p className="text-xs text-white/50">마감 전까지 바꿔서 다시 제출할 수 있어요</p>}
    </div>
  )
}
