"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { Trophy, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { describePartyError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, partyPollInterval, stopWhenGone } from "@/lib/game/party/logic"
import type { PokerPuzzle } from "@/lib/game/party/types"
import { PokerBoard, SharedCards } from "./poker-board"
import { SubmissionBoard } from "../../_party/submission-board"
import { FACE_DOWN, fullRound, POKER_BASE_PATH, PokerResultList, PokerRevealBoard, PokerStandings, PokerTimeline } from "./poker-online"

function Message({ text }: { text: string }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg">{text}</p>
      <Button asChild variant="outline">
        <Link href={POKER_BASE_PATH}>기억 포커로 가기</Link>
      </Button>
    </div>
  )
}

function PokerDisplayRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const key = searchParams.get("key")
  const api = useMemo(() => partyApi("display"), [])
  const [registered, setRegistered] = useState(!key)
  const [registerError, setRegisterError] = useState("")
  const [origin, setOrigin] = useState("")

  useEffect(() => {
    setOrigin(window.location.origin) // eslint-disable-line react-hooks/set-state-in-effect -- 브라우저 주소는 마운트 후에만 안다
    if (!key) return
    let cancelled = false
    api
      .registerDisplay(code, key)
      .then(() => {
        if (cancelled) return
        setRegistered(true)
        router.replace(`${POKER_BASE_PATH}/${code}/display`)
      })
      .catch((e) => !cancelled && setRegisterError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, key, router])

  const fetcher = useCallback((known?: number) => api.getRoomView(code, known), [api, code])
  const { data: view, error, refresh } = usePolling(fetcher, (last) => partyPollInterval(last?.round ?? null), registered, stopWhenGone)
  useWakeLock(!!view && !stopWhenGone(error))

  const round = view?.round ?? null
  const puzzle = (round?.puzzle ?? null) as PokerPuzzle | null
  const playing = !!round && !round.revealed
  const seconds = useRemainingSeconds(playing ? round.remaining_ms : null)
  const expired = playing && round.remaining_ms !== null && (round.closed || seconds === 0)

  // 진행자 화면이 공개하지 못하면 마감 뒤 전광판이 대신 공개를 요청한다
  const requestedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!expired || !round || requestedRef.current === round.id) return
    const id = round.id
    const timer = setTimeout(() => {
      requestedRef.current = id
      api
        .reveal(code)
        .catch(() => {})
        .finally(refresh)
    }, 1500)
    return () => clearTimeout(timer)
  }, [expired, round, api, code, refresh])

  const errorCode = partyErrorCode(error)
  if (registerError || isFatalPartyError(errorCode)) {
    return <Message text={registerError || (errorCode === "not_host" ? "전광판 권한이 없습니다. 진행자 화면의 전광판 링크로 열어 주세요." : describePartyError(error))} />
  }
  if (!view) return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">전광판을 연결하는 중...</div>
  if (view.room.game !== "poker") return <Message text="다른 게임의 방이에요. 진행자 화면의 전광판 링크로 열어 주세요." />

  const joinUrl = origin ? `${origin}${POKER_BASE_PATH}/${code}` : ""
  const revealed = round?.revealed ? fullRound(puzzle) : null
  const entries = view.participants.map((p) => ({ id: p.id, name: p.name, picks: p.picks, points: p.points }))
  const roundLabel = round ? `${round.number}번째 판` : ""

  return (
    <div className="fixed inset-0 z-[60] flex flex-col gap-4 overflow-y-auto bg-[#0b1220] p-4 text-white lg:flex-row lg:overflow-hidden">
      <div className="relative flex min-h-[70vh] flex-1 flex-col items-center justify-center gap-4 overflow-hidden rounded-xl lg:min-h-0 bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] p-4">
        {!round && (
          <div className="space-y-3 text-center">
            <p className="text-4xl font-bold">기억 포커</p>
            <p className="text-white/60">QR을 찍고 들어와 주세요 · 곧 첫 판이 시작돼요</p>
          </div>
        )}
        {round && playing && puzzle && (
          <PokerTimeline
            roundId={round.id}
            elapsedMs={round.elapsed_ms}
            board={puzzle.board}
            title={roundLabel}
            renderPick={() => (
              <>
                <SharedCards cards={puzzle.shared} />
                <p className="text-lg text-white/80">
                  휴대폰에서 두 자리를 고르세요{seconds !== null && ` · ${seconds}초`}
                </p>
                <PokerBoard cards={FACE_DOWN} reserve="12rem" />
              </>
            )}
          />
        )}
        {revealed && (
          <>
            <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
              <SharedCards cards={revealed.shared} />
              <span className="text-white/70">노란 테두리 = 가장 좋은 두 자리 · 숫자 = 고른 사람 수</span>
            </div>
            <PokerRevealBoard round={revealed} entries={entries} reserve="12rem" />
          </>
        )}
        {round && <p className="absolute left-4 top-3 text-sm font-semibold text-white/70">{roundLabel}</p>}
      </div>

      <aside className="flex w-full shrink-0 flex-col gap-4 lg:w-96">
        <div className="flex items-center gap-4 rounded-xl bg-white/5 p-4">
          {joinUrl && (
            <div className="rounded-lg bg-white p-2">
              <QRCodeSVG value={joinUrl} size={112} marginSize={0} aria-label="참여 QR 코드" />
            </div>
          )}
          <div className="space-y-1">
            <p className="text-sm text-white/60">방 코드</p>
            <p className="font-mono text-3xl font-bold tracking-wider">{code}</p>
            <p className="flex items-center gap-1.5 text-sm text-white/60">
              <Users className="size-4" />
              {view.participant_count}명 참여
            </p>
          </div>
        </div>

        {round && (
          // 공개 뒤에는 아래 결과 목록이 승을 보여 주므로 배지 없이 시간만, 높이도 줄여 순위 칸을 남긴다
          <div className={cn("flex min-h-0 flex-col rounded-xl bg-white/5 p-4", revealed ? "max-h-[22vh]" : "max-h-[40vh]")}>
            <SubmissionBoard participants={view.participants} revealed={!!revealed} closed={!!expired} tone="dark" />
          </div>
        )}

        {revealed && (
          <div className="min-h-0 max-h-[30vh] overflow-auto rounded-xl bg-white/5 p-4">
            <p className="mb-2 text-sm text-white/60">{roundLabel} 결과</p>
            <PokerResultList round={revealed} entries={entries} tone="dark" limit={12} />
          </div>
        )}

        {view.participants.length > 0 && (
          <div className="min-h-40 flex-1 overflow-auto rounded-xl bg-white/5 p-4">
            <p className="mb-2 flex items-center gap-1.5 text-sm text-white/60">
              <Trophy className="size-4" />
              순위
            </p>
            <PokerStandings players={view.participants} tone="dark" limit={15} />
          </div>
        )}
      </aside>
    </div>
  )
}

/** 기억 포커 전광판(큰 화면) */
export function PokerDisplayPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <PokerDisplayRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
