"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { Check, Trophy, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { describePartyError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, partyPollInterval } from "@/lib/game/party/logic"
import { difficultyLabel, type PartyGameAdapter } from "./adapter"
import { StageOverlay } from "./stage-overlay"

function Message({ text, basePath, name }: { text: string; basePath: string; name: string }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg">{text}</p>
      <Button asChild variant="outline">
        <Link href={basePath}>{name}로 가기</Link>
      </Button>
    </div>
  )
}

function DisplayRoom<P>({ adapter, code }: { adapter: PartyGameAdapter<P>; code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const key = searchParams.get("key")
  const api = useMemo(() => partyApi("display"), [])
  const [registered, setRegistered] = useState(!key)
  const [registerError, setRegisterError] = useState("")
  const [origin, setOrigin] = useState("")

  // ?key= 로 들어오면 전광판으로 등록한 뒤 주소에서 key 를 지운다
  useEffect(() => {
    setOrigin(window.location.origin) // eslint-disable-line react-hooks/set-state-in-effect -- 브라우저 주소는 마운트 후에만 안다
    if (!key) return
    let cancelled = false
    api
      .registerDisplay(code, key)
      .then(() => {
        if (cancelled) return
        setRegistered(true)
        router.replace(`${adapter.basePath}/${code}/display`)
      })
      .catch((e) => !cancelled && setRegisterError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, key, router, adapter.basePath])

  const fetcher = useCallback((known?: number) => api.getRoomView(code, known), [api, code])
  const { data: view, error, refresh } = usePolling(fetcher, (last) => partyPollInterval(last?.round ?? null), registered)
  useWakeLock(!!view)

  const round = view?.round ?? null
  const seconds = useRemainingSeconds(round && !round.revealed ? round.remaining_ms : null)
  const expired = !!round && !round.revealed && round.remaining_ms !== null && (round.closed || seconds === 0)
  const puzzle = useMemo(() => (round ? adapter.parse(round.puzzle) : null), [round, adapter])

  // 진행자 화면이 공개하지 못하면(자리 비움 등) 마감 뒤 전광판이 대신 공개를 요청한다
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
    const text = registerError || (errorCode === "not_host" ? "전광판 권한이 없습니다. 진행자 화면의 전광판 링크로 열어 주세요." : describePartyError(error))
    return <Message text={text} basePath={adapter.basePath} name={adapter.name} />
  }

  if (!view) {
    return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">전광판을 연결하는 중...</div>
  }

  if (view.room.game !== adapter.id) {
    return <Message text="다른 게임의 방이에요. 진행자 화면의 전광판 링크로 열어 주세요." basePath={adapter.basePath} name={adapter.name} />
  }

  const joinUrl = origin ? `${origin}${adapter.basePath}/${code}` : ""
  const revealed = !!round?.revealed
  const correct = view.participants.filter((p) => p.correct)
  const Board = adapter.Board

  return (
    <div className="fixed inset-0 z-[60] flex flex-col gap-4 bg-[#0b1220] p-4 text-white lg:flex-row">
      <Board puzzle={puzzle} className="min-h-0 flex-1">
        <StageOverlay
          round={round?.number}
          difficulty={difficultyLabel(adapter, round?.difficulty)}
          seconds={round && !revealed ? seconds : null}
          answer={round?.answer}
          timeUp={revealed && round?.remaining_ms !== null}
          waiting={expired}
        />
        {!round && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-3xl font-bold">{adapter.name}</p>
            <p className="text-white/60">QR을 찍고 들어와 주세요 · 곧 문제가 나와요</p>
          </div>
        )}
      </Board>

      <aside className="flex w-full shrink-0 flex-col gap-4 lg:w-80">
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

        {round && !revealed && (
          <div className="rounded-xl bg-white/5 p-4 text-center">
            <p className="text-sm text-white/60">제출</p>
            <p className="font-mono text-5xl font-bold tabular-nums">
              {view.submitted_count}
              <span className="text-2xl text-white/50"> / {view.participant_count}</span>
            </p>
          </div>
        )}

        {revealed && (
          <div className="rounded-xl bg-white/5 p-4">
            <p className="mb-2 text-sm text-white/60">맞힌 사람 {correct.length}명</p>
            {correct.length === 0 ? (
              <p className="text-white/70">아무도 맞히지 못했어요</p>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {correct.map((p) => (
                  <li key={p.id} className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-1 text-sm text-emerald-200">
                    <Check className="size-3.5" />
                    {p.name}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {view.participants.length > 0 && (
          <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-white/5 p-4">
            <p className="mb-2 flex items-center gap-1.5 text-sm text-white/60">
              <Trophy className="size-4" />
              점수
            </p>
            <ol className="space-y-1">
              {view.participants.slice(0, 12).map((p, i) => (
                <li key={p.id} className={cn("flex items-center justify-between rounded-md px-3 py-1.5", i === 0 && p.score > 0 ? "bg-amber-400/20" : "bg-white/5")}>
                  <span className="truncate">
                    <span className="mr-2 font-mono text-white/50">{i + 1}</span>
                    {p.name}
                  </span>
                  <span className="font-mono tabular-nums">{p.score}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </aside>
    </div>
  )
}

/** 큰 화면(전광판): 문제 판, 참여 QR, 제출 현황, 맞힌 사람, 점수 */
export function PartyDisplayPage<P>({ adapter, code }: { adapter: PartyGameAdapter<P>; code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <DisplayRoom adapter={adapter} code={code.toUpperCase()} />
    </Suspense>
  )
}
