"use client"

// 얼음판 대소동 참가자 화면(휴대폰): 이름 입력, 대기, 입찰, 시연(동물 고르기·이동·되돌리기·포기), 결과와 최단 해 재생, 순위, 마감 tick
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type PointerEvent, type SetStateAction } from "react"
import Link from "next/link"
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Flag, Gamepad2, Play, Square, Trophy, Undo2 } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { useRoomEvents, useWakeLock } from "@/lib/buzzer/hooks"
import { BID_MAX, BID_MIN, DEMO_SECS, type Dir, type Positions } from "@/lib/game/ice-slide"
import { ANIMAL_NAMES, bonusLabel, createResponseGate, ICE_BASE_PATH, resultLine, targetLabel } from "@/lib/game/ice-slide-online"
import { describePartyError, isGoneError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import type { IceBid, IceBidResult, IceBoard, IceDemo, IceMoveResult, IceMyView, IceRound, IceUndoResult, PartyEvent } from "@/lib/game/party/types"
import { NameDialog, PARTY_NAME_KEY } from "../../_party/name-dialog"
import { Animal, TargetIcon } from "./animals"
import { IceBoardSvg, useEngineBoard } from "./ice-board"
import { RuleBadges, TileLegend } from "./tiles"
import { useDeadlineTick } from "./use-deadline-tick"
import { useSolutionReplay, type SolutionReplay } from "./use-solution-replay"

type Api = ReturnType<typeof partyApi>
type SetView = Dispatch<SetStateAction<IceMyView | null>>

const BID_FAIL: Record<Extract<IceBidResult, { ok: false }>["reason"], string> = {
  closed: "입찰이 끝났어요",
  not_lower: "더 적은 수만 부를 수 있어요",
  invalid: `${BID_MIN}~${BID_MAX} 사이로 불러 주세요`,
}
/** no_move 는 문구 없이 버튼만 흔든다 */
const MOVE_FAIL: Record<Exclude<Extract<IceMoveResult, { ok: false }>["reason"], "no_move">, string> = {
  limit: "더 움직일 수 없어요. 되돌리기를 써 보세요",
  not_ready: "아직 준비 시간이에요",
  not_demo: "지금은 시연 차례가 아니에요",
  closed: "시연 시간이 끝났어요",
  invalid: "움직일 수 없어요",
}
const UNDO_FAIL: Record<Extract<IceUndoResult, { ok: false }>["reason"], string> = {
  empty: "되돌릴 이동이 없어요",
  not_demo: "지금은 시연 차례가 아니에요",
  closed: "시연 시간이 끝났어요",
}
/** 바로 새로 불러야 하는 알림(보드 위치·단계가 바뀜). 나머지는 0~400ms 무작위 지연으로 몰림을 피한다 */
const IMMEDIATE_EVENTS = new Set<string>(["resync", "ice_move", "ice_undo", "ice_demo", "ice_result", "ice_round"])
/** 이 거리(px) 이상 끌면 스와이프로 본다 */
const SWIPE_MIN_PX = 30
const BID_NUMBERS = Array.from({ length: BID_MAX - BID_MIN + 1 }, (_, i) => BID_MIN + i)

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">{children}</div>
}

/** 얼음판 대소동 참가자 화면(휴대폰) */
export function IceParticipantPage({ code: rawCode }: { code: string }) {
  const code = rawCode.toUpperCase()
  const api = useMemo(() => partyApi("participant"), [])

  const [view, setView] = useState<IceMyView | null>(null)
  const [fatal, setFatal] = useState("")
  const [notice, setNotice] = useState("")
  const [joinError, setJoinError] = useState("")
  const [joining, setJoining] = useState(false)
  const [savedName] = useState(() => (typeof window === "undefined" ? "" : (localStorage.getItem(PARTY_NAME_KEY) ?? "")))

  // 방이 없거나 닫혔거나 다른 게임의 방이면 다시 시도하지 않는다
  const handleLoadError = useCallback((e: unknown) => {
    if (isGoneError(e) || partyErrorCode(e) === "invalid_game") setFatal(describePartyError(e))
    else setNotice(describePartyError(e))
  }, [])

  // 응답이 순서를 바꿔 도착하면(알림 새로고침끼리, 시연 응답의 즉시 반영과) 늦게 시작한 쪽만 반영해 동물이 뒤로 튀지 않게 한다
  const [gate] = useState(createResponseGate)
  const refresh = useCallback(async () => {
    const seq = gate.begin()
    try {
      const v = await api.getIceMyView(code)
      if (!gate.accept(seq)) return
      setView(v)
      setNotice("")
    } catch (e) {
      handleLoadError(e)
    }
  }, [api, code, gate, handleLoadError])
  /** 시연 응답을 응답 기다리지 않고 반영. 그 전에 시작한 새로고침 응답은 버린다 */
  const setLocalView: SetView = useCallback(
    (update) => {
      gate.mark()
      setView(update)
    },
    [gate],
  )

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      const seq = gate.begin()
      api
        .getIceMyView(code)
        .then((v) => {
          if (cancelled || !gate.accept(seq)) return
          setView(v)
          setNotice("")
        })
        .catch((e) => {
          if (cancelled) return
          handleLoadError(e)
          if (!isGoneError(e) && partyErrorCode(e) !== "invalid_game") timer = setTimeout(load, 3000)
        })
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [api, code, gate, handleLoadError])

  const joined = !!view?.joined && !fatal
  useWakeLock(joined)

  const onEvent = useCallback(
    (event: PartyEvent) => {
      const delay = IMMEDIATE_EVENTS.has(event.kind) ? 0 : Math.random() * 400
      setTimeout(() => void refresh(), delay)
    },
    [refresh],
  )
  const { connected } = useRoomEvents<PartyEvent>("participant", code, onEvent, joined, null, "party")

  // 실시간이 연결돼 있으면 진행 중에만 3초마다(놓친 알림 대비). 끊겼으면 시연 중 1초, 진행 중 2초, 그 밖 5초마다
  const playing = view?.board?.status === "playing"
  const demo = playing && view?.board?.round?.phase === "demo"
  useEffect(() => {
    if (!joined || (connected && !playing)) return
    const id = setInterval(() => void refresh(), connected ? 3000 : demo ? 1000 : playing ? 2000 : 5000)
    return () => clearInterval(id)
  }, [joined, connected, playing, demo, refresh])

  // 탭으로 돌아오면 바로 새로 불러 밀린 마감을 처리한다
  useEffect(() => {
    if (!joined) return
    const onVisible = () => document.visibilityState === "visible" && void refresh()
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [joined, refresh])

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

  const lobbyLink = (
    <Button asChild variant="outline">
      <Link href={ICE_BASE_PATH}>얼음판 대소동으로 가기</Link>
    </Button>
  )

  if (fatal)
    return (
      <Centered>
        <p className="text-lg">{fatal}</p>
        {lobbyLink}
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
  if (view.kicked)
    return (
      <Centered>
        <p className="text-lg">진행자가 방에서 내보냈습니다</p>
        {lobbyLink}
      </Centered>
    )

  const board = view.board
  const meId = view.participant?.id ?? null
  const mine = board?.standings.find((s) => s.id === meId) ?? null

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3 p-3 sm:p-6">
      <NameDialog open={!view.joined} gameName="얼음판 대소동" defaultName={savedName} error={joinError} pending={joining} onSubmit={handleJoin} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Gamepad2 className="h-5 w-5 text-primary" />
          <span className="font-semibold">{view.participant?.name ?? "참여자"}</span>
          <Badge variant="outline" className="font-mono">
            {code}
          </Badge>
        </div>
        {mine && board?.status !== "lobby" && (
          <Badge variant="secondary" className="gap-1">
            <Trophy className="h-3.5 w-3.5" />
            {mine.rank}위 · {mine.score}점
          </Badge>
        )}
      </div>

      {notice && (
        <p className="text-sm text-destructive" role="alert">
          {notice}
        </p>
      )}

      {board && board.status === "lobby" && <Waiting board={board} />}
      {board && board.status === "playing" && meId && <Playing code={code} api={api} board={board} meId={meId} setView={setLocalView} onChanged={refresh} />}
      {board && board.status === "ended" && <Finished board={board} meId={meId} />}
    </div>
  )
}

function Waiting({ board }: { board: IceBoard }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">진행자가 시작하면 게임이 시작돼요</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex gap-2" aria-hidden>
          {[0, 1, 2, 3].map((i) => (
            <Animal key={i} index={i} size={40} />
          ))}
        </div>
        <p className="text-muted-foreground">
          목표 {board.target_count}개 · {board.mode === "carry" ? "앞 라운드 위치에서 이어가기" : "매 라운드 무작위 배치"} · 참가자 {board.participant_count}명
        </p>
        <p className="text-muted-foreground">
          목표를 보고 몇 번 만에 동물을 목표 칸에 세울 수 있는지 불러요. 가장 적은 수를 부른 사람이 직접 보여 주고, 성공하면 목표를 얻어요.
        </p>
      </CardContent>
    </Card>
  )
}

/** 시연 동작(이동·되돌리기·포기). 요청은 한 번에 하나만 보내 연타해도 순서가 꼬이지 않는다 */
function useDemoActions(code: string, api: Api, setView: SetView, onChanged: () => Promise<void>, demoKey: string | null) {
  const busyRef = useRef(false)
  const [pending, setPending] = useState(false)
  // 문구는 그 시연(라운드·시연자)에서만 보인다
  const [stored, setStored] = useState<{ key: string | null; text: string; tone: "good" | "bad" } | null>(null)
  const setMessage = (m: { text: string; tone: "good" | "bad" } | null) => setStored(m && { ...m, key: demoKey })
  const message = stored && stored.key === demoKey ? stored : null
  const [shaking, setShaking] = useState(false)

  // 응답의 위치를 바로 반영한다(서버가 기준이고, 알림으로 곧 새로 불러온다)
  const applyLocal = useCallback(
    (positions: number[], update: (d: IceDemo) => IceDemo) =>
      setView((v) =>
        v?.board?.round?.demo ? { ...v, board: { ...v.board, positions, round: { ...v.board.round, demo: update(v.board.round.demo) } } } : v,
      ),
    [setView],
  )

  const exclusive = async (action: () => Promise<void>) => {
    if (busyRef.current) return
    busyRef.current = true
    setPending(true)
    try {
      await action()
    } catch (e) {
      setMessage({ text: describePartyError(e), tone: "bad" })
    } finally {
      busyRef.current = false
      setPending(false)
      void onChanged()
    }
  }

  const move = (animal: number, dir: Dir, before: Positions) =>
    exclusive(async () => {
      setMessage(null)
      const res = await api.moveIce(code, animal, dir)
      if (res.ok) {
        applyLocal(res.positions, (d) => ({ ...d, moves: [...d.moves, { a: animal, d: dir, from: before[animal], to: res.positions[animal] }] }))
        if (res.solved) setMessage({ text: "도착! 목표를 얻었어요", tone: "good" })
      } else if (res.reason === "no_move") {
        setShaking(true)
      } else {
        setMessage({ text: MOVE_FAIL[res.reason], tone: "bad" })
      }
    })

  const undo = () =>
    exclusive(async () => {
      setMessage(null)
      const res = await api.undoIce(code)
      if (res.ok) {
        const positions = res.positions
        if (positions) applyLocal(positions, (d) => ({ ...d, moves: d.moves.slice(0, -1), undos: d.undos + 1 }))
      } else {
        setMessage({ text: UNDO_FAIL[res.reason], tone: "bad" })
      }
    })

  const giveUp = () =>
    exclusive(async () => {
      setMessage(null)
      const res = await api.giveUpIce(code)
      if (!res.ok) setMessage({ text: "지금은 시연 차례가 아니에요", tone: "bad" })
    })

  return { pending, message, setMessage, shaking, stopShaking: () => setShaking(false), move, undo, giveUp }
}

function Playing({
  code,
  api,
  board,
  meId,
  setView,
  onChanged,
}: {
  code: string
  api: Api
  board: IceBoard
  meId: string
  setView: SetView
  onChanged: () => Promise<void>
}) {
  const round = board.round
  const engine = useEngineBoard(board)
  const target = round && board.targets ? board.targets[round.target] : null

  const counting = !!round && (round.phase === "bidding" || round.phase === "demo")
  const seconds = useRemainingSeconds(counting ? round.remaining_ms : null)
  const ready = useRemainingSeconds(round?.phase === "demo" ? round.ready_ms : null)
  const demo = round?.phase === "demo" ? round.demo : null
  const myDemo = !!demo && demo.participant_id === meId
  const preparing = ready !== null && ready > 0
  const demoOver = seconds === 0

  // 마감 처리: 입찰·시연 마감 모두 모든 참가자가 tick(서버가 이른 호출·중복은 무시)
  const onTicked = useCallback(() => void onChanged(), [onChanged])
  useDeadlineTick(api, code, round, onTicked)

  // 순위 탭을 보고 있어도 내 시연 차례가 오면 게임 탭으로 돌린다(렌더 중 파생 상태 갱신)
  const [tab, setTab] = useState("game")
  const myDemoKey = myDemo && round ? `${round.number}:${meId}` : null
  const [seenDemoKey, setSeenDemoKey] = useState<string | null>(null)
  if (myDemoKey !== seenDemoKey) {
    setSeenDemoKey(myDemoKey)
    if (myDemoKey) setTab("game")
  }

  // 고른 동물: 라운드마다 처음에는 목표 동물(무지개면 없음)
  const [picked, setPicked] = useState<{ round: number; animal: number | null } | null>(null)
  const animal = round && picked?.round === round.number ? picked.animal : (target?.color ?? null)
  const pickAnimal = (a: number) => round && setPicked({ round: round.number, animal: a })

  const actions = useDemoActions(code, api, setView, onChanged, demo ? `${round?.number}:${demo.participant_id}` : null)
  const atLimit = !!demo && demo.bid !== null && demo.moves.length >= demo.bid
  const canMove = myDemo && !preparing && !demoOver && !!board.positions
  const tryMove = (dir: Dir) => {
    if (!canMove || animal === null || !board.positions || actions.pending) return
    if (atLimit) {
      actions.setMessage({ text: MOVE_FAIL.limit, tone: "bad" })
      return
    }
    void actions.move(animal, dir, board.positions)
  }

  // 보드 위 스와이프(내 시연 중에만)
  const swipeRef = useRef<{ x: number; y: number } | null>(null)
  const onPointerDown = (e: PointerEvent) => {
    swipeRef.current = { x: e.clientX, y: e.clientY }
  }
  const onPointerUp = (e: PointerEvent) => {
    const start = swipeRef.current
    swipeRef.current = null
    if (!start) return
    const dx = e.clientX - start.x
    const dy = e.clientY - start.y
    if (Math.max(Math.abs(dx), Math.abs(dy)) < SWIPE_MIN_PX) return
    tryMove(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : dy > 0 ? 2 : 0)
  }

  // 결과 화면의 최단 해 재생
  const replay = useSolutionReplay(engine, round)

  return (
    <>
      <RuleBadges round={round} />
      <div
        className={cn("-mx-3 sm:mx-0", canMove && "touch-none")}
        onPointerDown={canMove ? onPointerDown : undefined}
        onPointerUp={canMove ? onPointerUp : undefined}
        onPointerCancel={() => {
          swipeRef.current = null
        }}
      >
        {engine && board.positions ? (
          <IceBoardSvg
            board={engine}
            positions={board.positions}
            target={target}
            selected={canMove ? animal : null}
            onCellAnimal={canMove ? pickAnimal : undefined}
            replay={replay.frames}
            moves={round?.demo?.moves}
            className="sm:rounded-lg"
          />
        ) : (
          <p className="py-16 text-center text-muted-foreground">보드를 준비하는 중...</p>
        )}
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="game">게임</TabsTrigger>
          <TabsTrigger value="standings">순위</TabsTrigger>
        </TabsList>

        <TabsContent value="game" className="space-y-3">
          {round && target ? (
            <>
              <Card>
                <CardContent className="flex items-center gap-3 pt-4">
                  <TargetIcon target={target} size={44} />
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted-foreground">
                      라운드 {round.number} / {board.target_count}
                    </p>
                    <p className="truncate font-semibold">{targetLabel(target)}</p>
                  </div>
                  <div className="flex shrink-0 gap-0.5" aria-hidden>
                    {(target.color === null ? [0, 1, 2, 3] : [target.color]).map((a) => (
                      <Animal key={a} index={a} size={target.color === null ? 22 : 32} />
                    ))}
                  </div>
                </CardContent>
              </Card>

              {(round.phase === "thinking" || round.phase === "bidding") && (
                <BidPanel key={round.number} code={code} api={api} round={round} meId={meId} seconds={seconds} onChanged={onChanged} />
              )}
              {round.phase === "demo" && demo && myDemo && (
                <MyDemo
                  demo={demo}
                  animal={animal}
                  onPick={pickAnimal}
                  preparing={preparing}
                  ready={ready}
                  seconds={seconds}
                  canMove={canMove}
                  onMove={tryMove}
                  actions={actions}
                />
              )}
              {round.phase === "demo" && demo && !myDemo && <Watching round={round} demo={demo} meId={meId} preparing={preparing} ready={ready} seconds={seconds} />}
              {round.phase === "result" && <RoundResult round={round} meId={meId} replay={replay} />}
              {round.tiles.snow.length + round.tiles.slopes.length + round.tiles.tunnels.length > 0 && (
                <Card>
                  <CardContent className="pt-4 text-sm">
                    <TileLegend tiles={round.tiles} />
                  </CardContent>
                </Card>
              )}
            </>
          ) : (
            <Card>
              <CardContent className="pt-6 text-center text-muted-foreground">진행자가 라운드를 열면 목표가 나와요</CardContent>
            </Card>
          )}
        </TabsContent>

        <TabsContent value="standings">
          <Card>
            <CardContent className="pt-4">
              <StandingsList board={board} meId={meId} />
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </>
  )
}

/** 입찰: 1~30 숫자를 고르고 "N번 입찰". 내 입찰보다 크거나 같은 수는 못 고른다 */
function BidPanel({
  code,
  api,
  round,
  meId,
  seconds,
  onChanged,
}: {
  code: string
  api: Api
  round: IceRound
  meId: string
  seconds: number | null
  onChanged: () => Promise<void>
}) {
  const [selected, setSelected] = useState<number | null>(null)
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone: "good" | "bad" } | null>(null)
  // 두 번 눌러도 요청은 하나. 받아들여진 입찰은 새로 불러오기 전에도 내 입찰로 보아 같은 수를 다시 보내지 않는다(성공 문구가 오류로 바뀌지 않게)
  const busyRef = useRef(false)
  const [accepted, setAccepted] = useState<number | null>(null)

  const myIndex = round.bids.findIndex((b) => b.participant_id === meId)
  const serverBid = myIndex >= 0 ? round.bids[myIndex].value : null
  const myBid = serverBid === null ? accepted : accepted === null ? serverBid : Math.min(serverBid, accepted)
  const pick = selected !== null && (myBid === null || selected < myBid) ? selected : null
  const closed = round.phase === "bidding" && seconds === 0
  const lowest = round.bids[0] ?? null

  const bid = async () => {
    if (pick === null || busyRef.current) return
    busyRef.current = true
    setPending(true)
    setMessage(null)
    try {
      const res = await api.bidIce(code, pick)
      if (res.ok) setAccepted(pick)
      setMessage(res.ok ? { text: `${pick}번 불렀어요`, tone: "good" } : { text: BID_FAIL[res.reason], tone: "bad" })
    } catch (e) {
      setMessage({ text: describePartyError(e), tone: "bad" })
    } finally {
      busyRef.current = false
      setPending(false)
      void onChanged()
    }
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            {lowest ? (
              <p className="truncate">
                최저 <span className="font-mono text-xl font-bold tabular-nums">{lowest.value}</span>번 · {lowest.name}
              </p>
            ) : (
              <p className="text-sm text-muted-foreground">아직 입찰이 없어요. 첫 입찰이 들어오면 60초가 시작돼요</p>
            )}
            <p className="text-sm text-muted-foreground">
              {myBid !== null ? (
                <>
                  내 입찰 <span className="font-semibold text-foreground">{myBid}번</span> · 시연 {myIndex + 1}순위
                </>
              ) : (
                "아직 부르지 않았어요"
              )}
            </p>
          </div>
          {round.phase === "bidding" && (
            <span className={cn("shrink-0 font-mono text-2xl font-bold tabular-nums", seconds !== null && seconds <= 10 && "text-destructive")}>
              {closed ? "마감" : seconds !== null ? formatClock(seconds) : ""}
            </span>
          )}
        </div>

        <div className="grid grid-cols-10 gap-1" role="group" aria-label="입찰할 수">
          {BID_NUMBERS.map((n) => (
            <Button
              key={n}
              variant={pick === n ? "default" : "outline"}
              className="h-10 px-0 font-mono tabular-nums"
              disabled={closed || (myBid !== null && n >= myBid)}
              aria-pressed={pick === n}
              onClick={() => setSelected(n)}
            >
              {n}
            </Button>
          ))}
        </div>

        <Button size="lg" className="h-14 w-full text-lg" disabled={pick === null || closed || pending} onClick={() => void bid()}>
          {pick === null ? "수를 골라 주세요" : `${pick}번 입찰`}
        </Button>

        {message && (
          <p className={cn("text-sm", message.tone === "good" ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")} role="status">
            {message.text}
          </p>
        )}
      </CardContent>
    </Card>
  )
}

const DIR_BUTTONS: { dir: Dir; label: string; Icon: typeof ArrowUp; cell: string }[] = [
  { dir: 0, label: "위로", Icon: ArrowUp, cell: "col-start-2 row-start-1" },
  { dir: 3, label: "왼쪽으로", Icon: ArrowLeft, cell: "col-start-1 row-start-2" },
  { dir: 1, label: "오른쪽으로", Icon: ArrowRight, cell: "col-start-3 row-start-2" },
  { dir: 2, label: "아래로", Icon: ArrowDown, cell: "col-start-2 row-start-3" },
]

/** 내 시연: 준비 카운트다운, 동물 고르기, 방향 버튼, 되돌리기, 포기 */
function MyDemo({
  demo,
  animal,
  onPick,
  preparing,
  ready,
  seconds,
  canMove,
  onMove,
  actions,
}: {
  demo: IceDemo
  animal: number | null
  onPick: (animal: number) => void
  preparing: boolean
  ready: number | null
  seconds: number | null
  canMove: boolean
  onMove: (dir: Dir) => void
  actions: ReturnType<typeof useDemoActions>
}) {
  const [confirmOpen, setConfirmOpen] = useState(false)
  const left = seconds === null ? null : Math.min(seconds, DEMO_SECS)

  if (preparing) {
    return (
      <Card>
        <CardContent className="space-y-1 pt-6 text-center">
          <p className="text-lg font-semibold">내 시연 차례예요! 준비하세요</p>
          <p className="font-mono text-6xl font-bold tabular-nums text-sky-500">{ready}</p>
          <p className="text-sm text-muted-foreground">
            {demo.bid !== null ? `${demo.bid}번 안에 ` : ""}목표 칸에 동물을 세우면 성공. 동물을 누르고 방향 버튼(또는 보드를 밀기)으로 움직여요
          </p>
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-lg">
            이동 <span className="font-mono text-2xl font-bold tabular-nums">{demo.moves.length}</span>
            {demo.bid !== null && <span className="font-mono tabular-nums text-muted-foreground"> / {demo.bid}</span>}
            {demo.undos > 0 && <span className="ml-2 text-xs text-muted-foreground">되돌리기 {demo.undos}회</span>}
          </p>
          <span className={cn("font-mono text-2xl font-bold tabular-nums", left !== null && left <= 10 && "text-destructive")}>
            {left === null ? "" : left === 0 ? "끝" : formatClock(left)}
          </span>
        </div>

        <div className="grid grid-cols-4 gap-2" role="group" aria-label="움직일 동물">
          {[0, 1, 2, 3].map((a) => (
            <Button
              key={a}
              variant={animal === a ? "default" : "outline"}
              className="h-auto flex-col gap-0.5 py-1.5"
              aria-pressed={animal === a}
              disabled={!canMove}
              onClick={() => onPick(a)}
            >
              <Animal index={a} size={30} />
              <span className="text-xs">{ANIMAL_NAMES[a]}</span>
            </Button>
          ))}
        </div>

        <div
          className={cn("mx-auto grid w-full max-w-xs grid-cols-3 grid-rows-3 gap-2", actions.shaking && "animate-[shake_0.35s_ease-in-out]")}
          onAnimationEnd={actions.stopShaking}
        >
          {DIR_BUTTONS.map(({ dir, label, Icon, cell }) => (
            <Button
              key={dir}
              variant="secondary"
              className={cn("h-16 w-full", cell)}
              aria-label={animal === null ? label : `${ANIMAL_NAMES[animal]} ${label}`}
              disabled={!canMove || animal === null || actions.pending}
              onClick={() => onMove(dir)}
            >
              <Icon className="size-8" />
            </Button>
          ))}
          <div className="col-start-2 row-start-2 flex items-center justify-center" aria-hidden>
            {animal !== null ? <Animal index={animal} size={40} /> : <span className="text-center text-xs text-muted-foreground">동물을 골라요</span>}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" className="h-12" disabled={!canMove || actions.pending || demo.moves.length === 0} onClick={() => void actions.undo()}>
            <Undo2 />
            되돌리기
          </Button>
          <Button variant="outline" className="h-12 text-destructive" disabled={!canMove || actions.pending} onClick={() => setConfirmOpen(true)}>
            <Flag />
            포기
          </Button>
        </div>

        {actions.message && (
          <p className={cn("text-sm", actions.message.tone === "good" ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")} role="status">
            {actions.message.text}
          </p>
        )}

        <Dialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>시연을 포기할까요?</DialogTitle>
              <DialogDescription>동물이 라운드 시작 위치로 돌아가고 다음 입찰자가 시연해요. 이번 라운드에는 다시 시연할 수 없어요.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button variant="outline" onClick={() => setConfirmOpen(false)}>
                계속하기
              </Button>
              <Button
                variant="destructive"
                disabled={actions.pending}
                onClick={() => {
                  setConfirmOpen(false)
                  void actions.giveUp()
                }}
              >
                포기
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}

/** 다른 사람 시연 중: 시연자·이동 수·남은 시간과 시연 순서 */
function Watching({
  round,
  demo,
  meId,
  preparing,
  ready,
  seconds,
}: {
  round: IceRound
  demo: IceDemo
  meId: string
  preparing: boolean
  ready: number | null
  seconds: number | null
}) {
  const left = seconds === null ? null : Math.min(seconds, DEMO_SECS)
  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        {preparing ? (
          <p className="text-lg">
            <span className="font-semibold">{demo.name}</span> 님 시연 준비 · <span className="font-mono font-bold tabular-nums">{ready}</span>
          </p>
        ) : (
          <div className="flex items-baseline justify-between gap-2">
            <p className="min-w-0 text-lg">
              <span className="font-semibold">{demo.name}</span> 님 시연 중 · 이동 <span className="font-mono font-bold tabular-nums">{demo.moves.length}</span>
              {demo.bid !== null && <span className="font-mono tabular-nums text-muted-foreground"> / {demo.bid}</span>}
            </p>
            <span className={cn("shrink-0 font-mono text-xl font-bold tabular-nums", left !== null && left <= 10 && "text-destructive")}>
              {left === null ? "" : formatClock(left)}
            </span>
          </div>
        )}
        <BidOrder bids={round.bids} demoId={demo.participant_id} meId={meId} />
      </CardContent>
    </Card>
  )
}

/** 시연 순서(적은 수, 같으면 먼저 부른 순). 실패한 사람은 줄을 긋는다 */
function BidOrder({ bids, demoId, meId }: { bids: IceBid[]; demoId: string | null; meId: string }) {
  if (bids.length === 0) return null
  return (
    <ol className="space-y-1 text-sm" aria-label="시연 순서">
      {bids.map((b, i) => (
        <li
          key={b.participant_id}
          className={cn(
            "flex items-baseline gap-2 rounded-md px-2 py-1",
            b.participant_id === demoId ? "bg-sky-500/15" : "bg-muted/50",
            b.participant_id === meId && "font-semibold",
          )}
        >
          <span className="w-5 shrink-0 tabular-nums text-muted-foreground">{i + 1}</span>
          <span className={cn("min-w-0 flex-1 truncate", b.failed && "text-muted-foreground line-through")}>
            {b.name}
            {b.participant_id === meId && " (나)"}
          </span>
          {b.failed && <span className="shrink-0 text-xs text-destructive">실패</span>}
          <span className="w-8 shrink-0 text-right font-mono tabular-nums">{b.value}</span>
        </li>
      ))}
    </ol>
  )
}

/** 라운드 결과: 성공한 사람과 횟수, 결과 문구, 최단 해 재생 버튼, 입찰 순서. ended 면 게임이 끝난 뒤의 마지막 라운드 */
function RoundResult({ round, meId, replay, ended = false }: { round: IceRound; meId: string; replay: SolutionReplay; ended?: boolean }) {
  const line = resultLine(round)
  const winner = round.outcome === "success" && round.demo ? round.demo : null
  return (
    <Card>
      <CardContent className="space-y-3 pt-4">
        {ended && <p className="text-xs text-muted-foreground">마지막 라운드 {round.number}</p>}
        <p className="text-xl font-bold">
          {winner
            ? winner.participant_id === meId
              ? `목표를 얻었어요! ${winner.moves.length}번`
              : `${winner.name} 님 성공! ${winner.moves.length}번`
            : "아무도 목표를 얻지 못했어요"}
        </p>
        {line && <p className="text-lg text-sky-600 dark:text-sky-400">{line}</p>}
        {(replay.canReplay || replay.on) && (
          <div className="flex flex-wrap gap-2">
            {replay.canReplay && (
              <Button variant="secondary" onClick={replay.start}>
                <Play />
                {replay.on ? "처음부터 다시 재생" : "최단 해 재생"}
              </Button>
            )}
            {replay.on && (
              <Button variant="ghost" onClick={replay.stop}>
                <Square />
                지금 위치 보기
              </Button>
            )}
          </div>
        )}
        <BidOrder bids={round.bids} demoId={null} meId={meId} />
        {!ended && <p className="text-sm text-muted-foreground">진행자가 다음 라운드를 열 때까지 기다려 주세요</p>}
      </CardContent>
    </Card>
  )
}

/** 순위: 점수(목표 + 보너스), 얻은 목표 아이콘, 보너스 개수. 나는 굵게 */
function StandingsList({ board, meId }: { board: IceBoard; meId: string | null }) {
  if (board.standings.length === 0) return <p className="text-sm text-muted-foreground">아직 참가자가 없어요</p>
  return (
    <ol className="space-y-2" aria-label="순위">
      {board.standings.map((s) => (
        <li key={s.id} className={cn("flex items-center gap-2", s.id === meId && "rounded-md bg-primary/10 font-semibold")}>
          <span className="w-10 shrink-0 px-1 tabular-nums text-muted-foreground">{s.rank}위</span>
          <span className="min-w-0 flex-1 truncate">
            {s.name}
            {s.id === meId && " (나)"}
          </span>
          <span className="flex shrink-0 flex-wrap justify-end gap-0.5">
            {s.targets.map((t) => (board.targets?.[t] ? <TargetIcon key={t} target={board.targets[t]} size={18} /> : null))}
          </span>
          {s.bonuses > 0 && <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-amber-600 dark:text-amber-400">{bonusLabel(s.bonuses)}</span>}
          <span className="w-6 shrink-0 pr-1 text-right font-mono font-bold tabular-nums">{s.score}</span>
        </li>
      ))}
    </ol>
  )
}

/** 게임 끝: 마지막 라운드 결과(보드와 최단 해 재생), 내가 얻은 목표, 최종 순위 */
function Finished({ board, meId }: { board: IceBoard; meId: string | null }) {
  const mine = board.standings.find((s) => s.id === meId) ?? null
  const round = board.round
  const engine = useEngineBoard(board)
  const replay = useSolutionReplay(engine, round)
  // _ice_finish 가 마지막 라운드 결과와 게임 끝을 한 번에 정하므로, 그 결과를 여기서 보여 준다
  const lastResult = round?.phase === "result" ? round : null
  return (
    <>
      {lastResult && engine && board.positions && (
        <>
          <div className="-mx-3 sm:mx-0">
            <IceBoardSvg
              board={engine}
              positions={board.positions}
              target={board.targets?.[lastResult.target] ?? null}
              replay={replay.frames}
              moves={lastResult.demo?.moves}
              className="sm:rounded-lg"
            />
          </div>
          <RoundResult round={lastResult} meId={meId ?? ""} replay={replay} ended />
        </>
      )}
      <Card>
        <CardContent className="space-y-2 pt-6 text-center">
          <p className="text-sm text-muted-foreground">게임 끝 · 내 점수</p>
          <p className="text-3xl font-bold tabular-nums">{mine ? `${mine.score}점` : "-"}</p>
          {mine && mine.targets.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1">
              {mine.targets.map((t) => (board.targets?.[t] ? <TargetIcon key={t} target={board.targets[t]} size={28} /> : null))}
            </div>
          )}
          {mine && mine.bonuses > 0 && <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">목표 {mine.targets.length}개, {bonusLabel(mine.bonuses)}</p>}
          {mine && <p className="font-semibold text-amber-600 dark:text-amber-400">{mine.rank}위</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">최종 순위</CardTitle>
        </CardHeader>
        <CardContent>
          <StandingsList board={board} meId={meId} />
        </CardContent>
      </Card>
    </>
  )
}
