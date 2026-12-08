"use client"

import { Suspense, use, useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { BellRing, Trophy } from "lucide-react"
import { Button } from "@/components/ui/button"
import { BuzzerError, buzzerApi, describeError } from "@/lib/buzzer/api"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { pollInterval, visibleBuzzes } from "@/lib/buzzer/logic"
import type { RoundStatus } from "@/lib/buzzer/types"
import { cn } from "@/lib/utils"
import { BuzzList } from "../../_components/buzz-list"
import { JoinQr } from "../../_components/join-qr"
import { Scoreboard } from "../../_components/scoreboard"

const STATUS_LABEL: Record<RoundStatus, string> = { locked: "대기 중", open: "누르세요!", closed: "마감" }

/** 사이드바를 포함한 레이아웃 전체를 덮는 전광판 화면 */
function Overlay({ children }: { children: React.ReactNode }) {
  return <div className="fixed inset-0 z-50 overflow-auto bg-background">{children}</div>
}

function DisplayRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const key = searchParams.get("key")
  const api = useMemo(() => buzzerApi("display"), [])

  const [registered, setRegistered] = useState(!key)
  const [registerError, setRegisterError] = useState("")
  const [origin, setOrigin] = useState("")

  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => !cancelled && setOrigin(window.location.origin))
    if (key) {
      api
        .registerDisplay(code, key)
        .then(() => {
          if (cancelled) return
          setRegistered(true)
          router.replace(`/collaboration/buzzer/${code}/display`)
        })
        .catch((e) => !cancelled && setRegisterError(describeError(e)))
    }
    return () => {
      cancelled = true
    }
  }, [api, code, key, router])

  const fetcher = useCallback((known?: number) => api.getRoomView(code, known), [api, code])
  const { data: view, error } = usePolling(fetcher, (last) => pollInterval(last?.round ?? null), registered)
  useWakeLock(!!view)

  const errorCode = error instanceof BuzzerError ? error.code : null
  if (registerError || errorCode === "not_host" || errorCode === "room_not_found") {
    return (
      <Overlay>
        <div className="flex h-full flex-col items-center justify-center gap-6 p-8 text-center">
          <p className="text-2xl">
            {registerError || (errorCode === "not_host" ? "전광판 링크가 올바르지 않습니다" : describeError(error))}
          </p>
          <p className="text-muted-foreground">진행자 화면의 &lsquo;전광판&rsquo; 링크로 다시 열어 주세요.</p>
          <Button asChild variant="outline">
            <Link href="/collaboration/buzzer">부저 로비로 가기</Link>
          </Button>
        </div>
      </Overlay>
    )
  }

  if (!view) {
    return (
      <Overlay>
        <div className="flex h-full items-center justify-center text-2xl text-muted-foreground">전광판을 준비하는 중...</div>
      </Overlay>
    )
  }

  const { round } = view
  const settings = view.room.settings
  const joinUrl = `${origin}/collaboration/buzzer/${code}`
  const shown = visibleBuzzes(view.buzzes, settings.display_mode)
  const [first, ...rest] = shown
  const winner = view.buzzes.find((b) => b.participant_id === round.winner_participant_id)
  const showScores = settings.scoring_enabled && view.participants.length > 0

  return (
    <Overlay>
      <div className="flex min-h-full flex-col gap-6 p-6 md:p-10">
        <header className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BellRing className="h-8 w-8 text-primary" />
            <span className="text-2xl font-bold">라운드 {round.number}</span>
          </div>
          <span
            className={cn(
              "rounded-full px-5 py-2 text-2xl font-bold",
              round.status === "open" ? "animate-pulse bg-red-500 text-white" : "bg-muted text-muted-foreground",
            )}
          >
            {STATUS_LABEL[round.status]}
          </span>
          <div className="text-right">
            <div className="text-sm text-muted-foreground">방 코드</div>
            <div className="font-mono text-3xl font-bold tracking-widest">{code}</div>
          </div>
        </header>

        <div className={cn("grid flex-1 gap-8", showScores && "lg:grid-cols-[1fr_380px]")}>
          <main className="flex flex-col justify-center">
            {round.status === "locked" ? (
              <div className="flex flex-col items-center justify-center gap-8 text-center">
                {origin && <JoinQr url={joinUrl} size={320} />}
                <div>
                  <p className="text-3xl font-semibold">QR을 찍어 참여하세요</p>
                  <p className="mt-2 text-xl text-muted-foreground">
                    또는 방 코드 <span className="font-mono font-bold text-foreground">{code}</span> 입력 · {view.participant_count}명 참여 중
                  </p>
                </div>
              </div>
            ) : !first ? (
              <p className="text-center text-5xl font-bold text-muted-foreground">
                {round.status === "open" ? "가장 먼저 누르는 사람은?" : "누른 사람이 없습니다"}
              </p>
            ) : (
              <div className="space-y-6">
                {winner && (
                  <div className="rounded-3xl bg-emerald-500 px-10 py-8 text-center text-white shadow-2xl shadow-emerald-500/30">
                    <div className="text-3xl font-semibold opacity-90">정답!</div>
                    <div className="truncate text-8xl font-black">{winner.name}</div>
                  </div>
                )}
                {!winner && (
                  <div
                    className={cn(
                      "rounded-3xl border-4 px-10 py-8 text-center",
                      first.participant_id === round.current_turn_participant_id && !first.result
                        ? "border-amber-400 bg-amber-400/10"
                        : "border-primary/30",
                      first.result === "wrong" && "opacity-50",
                    )}
                  >
                    <div className="text-3xl font-semibold text-muted-foreground">1등</div>
                    <div className={cn("truncate text-8xl font-black", first.result === "wrong" && "line-through")}>{first.name}</div>
                  </div>
                )}
                {/* 정답 배너가 1등 카드를 대신하면 1등부터 전부, 아니면 2등부터 */}
                {(winner ? shown : rest).length > 0 && (
                  <BuzzList buzzes={winner ? shown : rest} currentTurnId={round.current_turn_participant_id} size="large" />
                )}
              </div>
            )}
          </main>

          {showScores && (
            <aside className="rounded-3xl border bg-muted/30 p-6">
              <h2 className="mb-4 flex items-center gap-2 text-2xl font-bold">
                <Trophy className="h-7 w-7 text-amber-500" />
                점수
              </h2>
              <Scoreboard participants={view.participants} size="large" limit={10} />
            </aside>
          )}
        </div>
      </div>
    </Overlay>
  )
}

export default function BuzzerDisplayPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return (
    <Suspense fallback={null}>
      <DisplayRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
