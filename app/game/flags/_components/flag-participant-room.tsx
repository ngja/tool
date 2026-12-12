"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { Check, Gamepad2, Send, Trophy } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { triggerRandomConfetti } from "@/lib/utils/confetti"
import { useRoomEvents, useWakeLock } from "@/lib/buzzer/hooks"
import { describePartyError, partyApi, isGoneError } from "@/lib/game/party/api"
import { startPickFetch } from "@/lib/game/party/pick-fetch"
import type { FlagPuzzle, PartyEvent, PartyMyView, PartyRound } from "@/lib/game/party/types"
import { NameDialog, PARTY_NAME_KEY } from "../../_party/name-dialog"
import { FlagGrid, FlagTimeline, PickCell, RevealCell, stageLabel } from "./flag-board"
import { preloadFlags } from "./flag-image"
import { configOf, FLAG_BASE_PATH, FlagScoreTable, matchOutcome } from "./online-shared"

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">{children}</div>
}

/** 만국기 참여자 화면(휴대폰): 이름 입력, 국기 보기(설정에 따라), 고르기, 결과 */
export function FlagParticipantPage({ code: rawCode }: { code: string }) {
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

  const sameGame = !view || view.game === "flag"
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
  const puzzle = (round?.puzzle ?? null) as FlagPuzzle | null
  const playing = !!round && !round.revealed

  // 고르기 시간이 되면 판을 받으러 간다(사람마다 조금씩 흩어서, 받을 때까지 다시 시도)
  const pickMs = playing && round ? round.pick_ms : null
  const roundId = round?.id
  const hasGrid = !!puzzle?.grid
  useEffect(() => {
    if (pickMs === null || hasGrid) return
    return startPickFetch(pickMs, () => void refresh())
  }, [roundId, pickMs, hasGrid, refresh])

  // 국기 그림을 미리 받아 둔다
  useEffect(() => {
    if (puzzle?.shown) void preloadFlags(puzzle.shown)
  }, [puzzle?.shown])
  useEffect(() => {
    if (puzzle?.grid) void preloadFlags(puzzle.grid)
  }, [puzzle?.grid])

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

  const ids = useMemo(() => (view?.standings ?? []).map((s) => s.id), [view?.standings])
  const history = view?.history ?? []
  const stale = !!round?.revealed && !history.some((h) => h.number === round.number)
  const outcome = matchOutcome(history, ids)
  const maxPoints = round?.max_picks ?? 0

  const celebratedRef = useRef<string | null>(null)
  const perfectRound = round?.revealed && !stale && view?.my_answer?.points === maxPoints && maxPoints > 0 ? round.id : null
  useEffect(() => {
    if (!perfectRound || celebratedRef.current === perfectRound) return
    celebratedRef.current = perfectRound
    triggerRandomConfetti()
  }, [perfectRound])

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
      <Link href={FLAG_BASE_PATH}>만국기로 가기</Link>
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

  const config = configOf(round?.difficulty)
  const me = view.participant?.id ?? null
  const done = outcome.kind === "done" && history.length > 0
  const eliminated = done && outcome.kind === "done" ? outcome.eliminated : null

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-3 sm:p-6">
      <NameDialog open={!view.joined} gameName="만국기" defaultName={savedName} error={joinError} pending={joining} onSubmit={handleJoin} />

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

      {done && (
        <Card className={cn(eliminated === me ? "border-rose-500/50" : "border-emerald-500/50")}>
          <CardContent className="py-5 text-center">
            <p className="text-lg font-bold">
              {eliminated === me ? "아쉽게도 탈락했어요" : eliminated ? `${view.standings?.find((s) => s.id === eliminated)?.name}님이 탈락했어요` : "경기가 끝났어요"}
            </p>
            <p className="text-sm text-muted-foreground">진행자가 새 경기를 시작하면 다시 참여할 수 있어요</p>
          </CardContent>
        </Card>
      )}

      {(!round || stale) && !done && (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">진행자가 라운드를 시작하면 국기가 지나가요</CardContent>
        </Card>
      )}

      {round && playing && (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] p-3 text-white">
          <p className="text-sm text-white/60">
            {stageLabel(round)} · 난이도 {config.label}
            {view.in_round === false && " · 관전 중(연장전은 동점자만 참가)"}
          </p>
          <FlagTimeline
            config={config}
            roundId={round.id}
            elapsedMs={round.elapsed_ms}
            shown={puzzle?.shown ?? null}
            title={stageLabel(round)}
            hiddenHint={view.settings.show_puzzle ? "국기를 불러오는 중..." : "큰 화면의 국기를 외우세요"}
            renderPick={() =>
              view.in_round === false ? (
                <p className="text-white/70">동점자들이 고르는 중이에요</p>
              ) : puzzle?.grid ? (
                <PickForm key={round.id} round={round} grid={puzzle.grid} config={config} submitted={view.my_answer?.picks ?? null} api={api} onDone={refresh} />
              ) : (
                <p className="text-white/70">국기판을 불러오는 중...</p>
              )
            }
          />
        </div>
      )}

      {round?.revealed && !stale && puzzle?.grid && puzzle.shown && (
        <>
          <Card>
            <CardContent className="space-y-1 pt-6 text-center">
              <p className="text-sm text-muted-foreground">{stageLabel(round)} 결과</p>
              {view.in_round === false ? (
                <p className="text-lg">이번 연장전은 관전했어요</p>
              ) : (
                <p className="text-4xl font-bold tabular-nums">
                  {view.my_answer?.points ?? 0}
                  <span className="text-xl text-muted-foreground"> / {maxPoints}점</span>
                </p>
              )}
              <p className="text-sm text-muted-foreground">
                {(view.results ?? [])
                  .slice(0, 5)
                  .map((r) => `${r.name} ${r.points ?? 0}`)
                  .join(" · ")}
              </p>
            </CardContent>
          </Card>
          <div className="rounded-xl bg-[#0b1220] p-3 text-white">
            <p className="mb-2 text-center text-xs text-white/60">초록 테두리 = 앞서 나온 국기 · 배지 = 내가 고른 국기</p>
            <FlagGrid grid={puzzle.grid} cols={config.cols} rows={config.rows} withNames reserve="0rem">
              {(c) => {
                const mine = !!view.my_answer?.picks?.includes(c)
                const hit = puzzle.shown!.includes(c)
                return <RevealCell code={c} hit={hit} mine={mine} badge={mine ? (hit ? "✓" : "✗") : null} />
              }}
            </FlagGrid>
          </div>
        </>
      )}

      {view.standings && view.standings.length > 0 && (history.length > 0 || done) && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">점수</CardTitle>
          </CardHeader>
          <CardContent>
            <FlagScoreTable players={view.standings} history={history} eliminated={eliminated} me={me} limit={12} />
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function PickForm({
  round,
  grid,
  config,
  submitted,
  api,
  onDone,
}: {
  round: PartyRound
  grid: string[]
  config: ReturnType<typeof configOf>
  submitted: string[] | null
  api: ReturnType<typeof partyApi>
  onDone: () => Promise<void>
}) {
  const [selection, setSelection] = useState<string[]>(submitted ?? [])
  const [sent, setSent] = useState<string[] | null>(submitted)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState("")
  const max = round.max_picks ?? config.picks
  const closed = round.closed
  const unchanged = sent !== null && sent.length === selection.length && sent.every((c) => selection.includes(c))

  const toggle = (c: string) => setSelection((s) => (s.includes(c) ? s.filter((x) => x !== c) : s.length >= max ? s : [...s, c]))

  const submit = async () => {
    setPending(true)
    setError("")
    try {
      const res = await api.submitPicks(round.id, selection)
      if (res.ok) setSent(res.picks)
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
      <div className="flex w-full items-center justify-between gap-2">
        <span className="text-sm text-white/70">
          앞서 나온 국기 ·{" "}
          <span className="font-mono font-semibold text-white">
            {selection.length} / {max}
          </span>
        </span>
        <Button size="sm" variant="secondary" onClick={submit} disabled={pending || closed || unchanged}>
          {sent !== null && unchanged ? <Check /> : <Send />}
          {sent === null ? "제출" : unchanged ? "제출됨" : "다시 제출"}
        </Button>
      </div>
      <FlagGrid grid={grid} cols={config.cols} rows={config.rows} reserve="0rem">
        {(c) => <PickCell code={c} on={selection.includes(c)} dim={selection.length >= max} onClick={closed ? undefined : () => toggle(c)} />}
      </FlagGrid>
      {error && <p className="text-sm text-rose-300">{error}</p>}
      {sent !== null && !closed && <p className="text-xs text-white/50">마감 전까지 바꿔서 다시 제출할 수 있어요</p>}
    </div>
  )
}
