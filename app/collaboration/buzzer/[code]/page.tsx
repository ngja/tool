"use client"

import { use, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { BellRing, Trophy } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { BuzzerError, buzzerApi, describeError } from "@/lib/buzzer/api"
import { useCountdown, useRoomEvents, useWakeLock } from "@/lib/buzzer/hooks"
import { createSingleFlight } from "@/lib/buzzer/logic"
import type { MyView, RoomEvent } from "@/lib/buzzer/types"
import { cn } from "@/lib/utils"
import { BUZZER_NAME_KEY, NameDialog } from "../_components/name-dialog"

type ButtonState = "locked" | "open" | "pressed" | "my_turn" | "correct" | "wrong" | "penalty" | "closed"

const BUTTON_STYLE: Record<ButtonState, string> = {
  locked: "bg-muted text-muted-foreground",
  open: "bg-red-500 text-white shadow-2xl shadow-red-500/40 active:scale-[0.97] dark:bg-red-600",
  pressed: "bg-primary text-primary-foreground",
  my_turn: "bg-amber-400 text-amber-950 animate-pulse",
  correct: "bg-emerald-500 text-white",
  wrong: "bg-zinc-500 text-white",
  penalty: "border-4 border-red-500 bg-red-500/10 text-red-600 dark:text-red-400",
  closed: "bg-muted text-muted-foreground",
}

function buttonState(view: MyView, penaltySeconds: number): ButtonState {
  const mine = view.my_buzz
  if (mine?.result === "correct") return "correct"
  // 결과 비공개(send_results=false)여도 패널티 남은 시간은 항상 오므로 먼저 보여준다
  if (penaltySeconds > 0) return "penalty"
  if (mine) {
    if (mine.result === "wrong") return "wrong"
    if (view.is_my_turn) return "my_turn"
    return "pressed"
  }
  if (view.round.status === "open") return "open"
  if (view.round.status === "locked") return "locked"
  return "closed"
}

function buttonLabel(state: ButtonState, view: MyView, penaltySeconds: number): { title: string; sub?: string } {
  const rank = view.my_buzz?.rank
  switch (state) {
    case "open":
      return { title: "누르세요!" }
    case "locked":
      return { title: "대기 중", sub: "진행자가 부저를 열면 누를 수 있어요" }
    case "pressed":
      return { title: rank ? `${rank}번째` : "눌렀음", sub: rank ? "눌렀어요" : undefined }
    case "my_turn":
      return { title: "내 차례!", sub: "답을 말해 주세요" }
    case "correct":
      return { title: "정답!" }
    case "wrong":
      return { title: "오답" }
    case "penalty":
      return { title: `${penaltySeconds}초`, sub: "후 다시 누를 수 있어요" }
    case "closed":
      return { title: "마감", sub: "다음 라운드를 기다려 주세요" }
  }
}

export default function BuzzerParticipantPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: rawCode } = use(params)
  const code = rawCode.toUpperCase()
  const api = useMemo(() => buzzerApi("participant"), [])

  const [view, setView] = useState<MyView | null>(null)
  const [fatal, setFatal] = useState("")
  const [notice, setNotice] = useState("")
  const [joinError, setJoinError] = useState("")
  const [joining, setJoining] = useState(false)
  const [savedName] = useState(() => (typeof window === "undefined" ? "" : localStorage.getItem(BUZZER_NAME_KEY) ?? ""))

  const handleLoadError = useCallback((e: unknown) => {
    if (e instanceof BuzzerError && e.code === "room_not_found") setFatal(describeError(e))
    else setNotice(describeError(e))
  }, [])

  const refresh = useCallback(async () => {
    try {
      setView(await api.getMyView(code))
      setNotice("")
    } catch (e) {
      handleLoadError(e)
    }
  }, [api, code, handleLoadError])

  // 첫 로딩: 일시적 오류(행사장 와이파이, 익명 로그인 한도 등)면 3초마다 다시 시도한다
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
          if (!(e instanceof BuzzerError && e.code === "room_not_found")) timer = setTimeout(load, 3000)
        })
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [api, code, handleLoadError])

  const joined = !!view?.joined
  useWakeLock(joined)

  const onEvent = useCallback(
    (event: RoomEvent) => {
      if (event.kind === "resync") {
        void refresh()
        return
      }
      // 버튼 활성 여부는 신호만으로 즉시 바꾸고, 자세한 내용은 다시 읽는다
      setView((v) => {
        if (!v) return v
        const sameRound = v.round.id === event.round_id
        return {
          ...v,
          round: { id: event.round_id, number: event.round_number, status: event.status, finished: sameRound && v.round.finished },
          my_buzz: sameRound ? v.my_buzz : null,
          is_my_turn: sameRound ? v.is_my_turn : false,
        }
      })
      const delay = event.kind === "round_opened" ? 0 : Math.random() * 250
      setTimeout(() => void refresh(), delay)
    },
    [refresh],
  )
  const { connected } = useRoomEvents("participant", code, onEvent, joined, view?.participant?.id ?? null)

  // 실시간 채널이 끊겨 있는 동안에는 5초마다 직접 다시 읽는다(신호를 놓쳐도 화면이 맞춰지도록)
  useEffect(() => {
    if (!joined || connected) return
    const id = setInterval(() => void refresh(), 5000)
    return () => clearInterval(id)
  }, [joined, connected, refresh])

  const penaltySeconds = useCountdown(view?.penalty_remaining_ms ?? null)

  const press = useMemo(
    () =>
      createSingleFlight(async (current: MyView) => {
        if (current.my_buzz) return
        // 화면은 잠김인데 실제로는 열렸을 수 있다(신호 유실). 누르면 서버 상태부터 다시 읽는다.
        if (current.round.status !== "open") return refresh()
        try {
          const res = await api.buzz(current.round.id)
          setNotice("")
          if (res.ok) {
            navigator.vibrate?.(60)
            setView((v) => (v ? { ...v, my_buzz: { rank: res.rank, delta_ms: res.delta_ms, result: null } } : v))
            void refresh()
          } else if (res.reason === "penalty") {
            setView((v) => (v ? { ...v, penalty_remaining_ms: res.penalty_remaining_ms } : v))
          } else {
            void refresh()
          }
        } catch (e) {
          if (e instanceof BuzzerError && e.code === "kicked") void refresh()
          else setNotice(describeError(e))
        }
      }),
    [api, refresh],
  )

  const handleJoin = async (name: string) => {
    setJoining(true)
    setJoinError("")
    try {
      await api.joinRoom(code, name)
      localStorage.setItem(BUZZER_NAME_KEY, name)
      await refresh()
    } catch (e) {
      setJoinError(describeError(e))
    } finally {
      setJoining(false)
    }
  }

  if (fatal) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{fatal}</p>
        <Button asChild variant="outline">
          <Link href="/collaboration/buzzer">부저 로비로 가기</Link>
        </Button>
      </div>
    )
  }

  if (!view) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-3 p-6 text-center text-muted-foreground">
        <p>방에 연결하는 중...</p>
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
      </div>
    )
  }

  if (view.kicked) {
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">진행자가 방에서 내보냈습니다</p>
        <Button asChild variant="outline">
          <Link href="/collaboration/buzzer">부저 로비로 가기</Link>
        </Button>
      </div>
    )
  }

  const state = buttonState(view, penaltySeconds)
  const label = buttonLabel(state, view, penaltySeconds)
  const showResults = !!view.results && view.results.buzzes.length > 0 && (state !== "open" && state !== "locked")

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-4 p-3 sm:p-6">
      <NameDialog open={!view.joined} defaultName={savedName} error={joinError} pending={joining} onSubmit={handleJoin} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BellRing className="h-5 w-5 text-primary" />
          <span className="font-semibold">{view.participant?.name ?? "참여자"}</span>
          <Badge variant="outline" className="font-mono">
            {code}
          </Badge>
        </div>
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>라운드 {view.round.number}</span>
          {view.settings.scoring_enabled && view.participant && (
            <Badge variant="secondary" className="gap-1">
              <Trophy className="h-3.5 w-3.5" />
              {view.participant.score}점
            </Badge>
          )}
        </div>
      </div>

      <button
        type="button"
        aria-label={label.title}
        disabled={!view.joined}
        onPointerDown={(e) => {
          e.preventDefault()
          void press(view)
        }}
        onClick={(e) => {
          // 키보드(Enter/Space)로 누른 경우만 처리. 포인터는 pointerdown 에서 이미 처리했다.
          if (e.detail === 0) void press(view)
        }}
        onContextMenu={(e) => e.preventDefault()}
        style={{ touchAction: "manipulation", WebkitTapHighlightColor: "transparent" }}
        className={cn(
          "flex min-h-[50vh] w-full select-none flex-col items-center justify-center gap-2 rounded-[2rem] transition-all duration-150",
          BUTTON_STYLE[state],
        )}
      >
        <span className="text-5xl font-black tracking-tight sm:text-6xl">{label.title}</span>
        {label.sub && <span className="text-base font-medium opacity-80">{label.sub}</span>}
      </button>

      {notice && (
        <p className="text-center text-sm text-destructive" role="alert">
          {notice}
        </p>
      )}

      {showResults && view.results && (
        <Card>
          <CardContent className="space-y-2 pt-6">
            {view.results.winner_name && (
              <p className="text-center font-semibold text-emerald-600 dark:text-emerald-400">
                정답자: {view.results.winner_name}
              </p>
            )}
            <ol className="space-y-1">
              {view.results.buzzes.map((b) => (
                <li key={b.rank} className="flex items-center justify-between rounded-md bg-muted/50 px-3 py-2 text-sm">
                  <span>
                    <span className="mr-2 font-mono text-muted-foreground">{b.rank}</span>
                    {b.name}
                  </span>
                  {b.result && (
                    <Badge variant={b.result === "correct" ? "default" : "secondary"}>
                      {b.result === "correct" ? "정답" : "오답"}
                    </Badge>
                  )}
                </li>
              ))}
            </ol>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
