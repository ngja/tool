"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { Trophy, Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { describePartyError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, partyPollInterval, stopWhenGone } from "@/lib/game/party/logic"
import type { FlagPuzzle } from "@/lib/game/party/types"
import { FlagGrid, FlagTimeline, PickCell, RevealCell, stageLabel } from "./flag-board"
import { preloadFlags } from "./flag-image"
import { SubmissionBoard } from "../../_party/submission-board"
import { configOf, FLAG_BASE_PATH, FlagScoreTable, flagSubmitResult, matchOutcome } from "./online-shared"

function Message({ text }: { text: string }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg">{text}</p>
      <Button asChild variant="outline">
        <Link href={FLAG_BASE_PATH}>만국기로 가기</Link>
      </Button>
    </div>
  )
}

function FlagDisplayRoom({ code }: { code: string }) {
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
        router.replace(`${FLAG_BASE_PATH}/${code}/display`)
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
  const puzzle = (round?.puzzle ?? null) as FlagPuzzle | null
  const history = useMemo(() => view?.history ?? [], [view?.history])
  const stale = !!round?.revealed && !history.some((h) => h.number === round.number)
  const current = stale ? null : round
  const playing = !!current && !current.revealed
  const seconds = useRemainingSeconds(playing ? current.remaining_ms : null)
  const expired = playing && current.remaining_ms !== null && (current.closed || seconds === 0)

  useEffect(() => {
    if (puzzle?.grid) void preloadFlags(puzzle.grid)
  }, [puzzle?.grid])

  // 진행자 화면이 공개하지 못하면 마감 뒤 전광판이 대신 공개를 요청한다
  const requestedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!expired || !current || requestedRef.current === current.id) return
    const id = current.id
    const timer = setTimeout(() => {
      requestedRef.current = id
      api
        .reveal(code)
        .catch(() => {})
        .finally(refresh)
    }, 1500)
    return () => clearTimeout(timer)
  }, [expired, current, api, code, refresh])

  const errorCode = partyErrorCode(error)
  if (registerError || isFatalPartyError(errorCode)) {
    return <Message text={registerError || (errorCode === "not_host" ? "전광판 권한이 없습니다. 진행자 화면의 전광판 링크로 열어 주세요." : describePartyError(error))} />
  }
  if (!view) return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">전광판을 연결하는 중...</div>
  if (view.room.game !== "flag") return <Message text="다른 게임의 방이에요. 진행자 화면의 전광판 링크로 열어 주세요." />

  const joinUrl = origin ? `${origin}${FLAG_BASE_PATH}/${code}` : ""
  const config = configOf(current?.difficulty)
  const outcome = matchOutcome(
    history,
    view.participants.map((p) => p.id),
  )
  const done = outcome.kind === "done" && history.length > 0
  const eliminated = done && outcome.kind === "done" ? outcome.eliminated : null
  const nameOf = (id: string) => view.participants.find((p) => p.id === id)?.name ?? "?"

  return (
    <div className="fixed inset-0 z-[60] flex flex-col gap-4 overflow-y-auto bg-[#0b1220] p-4 text-white lg:flex-row lg:overflow-hidden">
      <div className="relative flex min-h-[70vh] flex-1 flex-col items-center justify-center gap-4 overflow-hidden rounded-xl lg:min-h-0 bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] p-4">
        {!current && (
          <div className="space-y-3 text-center">
            <p className="text-4xl font-bold">만국기</p>
            <p className="text-white/60">{done && eliminated ? `${nameOf(eliminated)}님 탈락` : "QR을 찍고 들어와 주세요 · 곧 라운드가 시작돼요"}</p>
          </div>
        )}
        {current && playing && puzzle && (
          <FlagTimeline
            config={config}
            roundId={current.id}
            elapsedMs={current.elapsed_ms}
            shown={puzzle.shown}
            title={stageLabel(current)}
            renderPick={() => (
              <>
                <p className="text-lg text-white/80">
                  휴대폰에서 판에 섞인 앞서 나온 국기 {current.max_picks}개를 찾으세요
                  {seconds !== null && ` · ${seconds}초`}
                </p>
                {puzzle.grid && (
                  <FlagGrid grid={puzzle.grid} cols={config.cols} rows={config.rows} reserve="8rem">
                    {(c) => <PickCell code={c} on={false} dim={false} />}
                  </FlagGrid>
                )}
              </>
            )}
          />
        )}
        {current?.revealed && puzzle?.grid && puzzle.shown && (
          <>
            <p className="text-lg text-white/80">
              {stageLabel(current)} · 초록 테두리가 앞서 나온 국기 · 숫자는 고른 사람 수
              {done && eliminated && <span className="ml-2 font-semibold text-rose-300">· {nameOf(eliminated)}님 탈락</span>}
            </p>
            <FlagGrid grid={puzzle.grid} cols={config.cols} rows={config.rows} withNames reserve="8rem">
              {(c) => <RevealCell code={c} hit={puzzle.shown!.includes(c)} badge={view.participants.filter((p) => p.picks?.includes(c)).length || null} />}
            </FlagGrid>
          </>
        )}
        {current && <p className="absolute left-4 top-3 text-sm font-semibold text-white/70">{stageLabel(current)}</p>}
      </div>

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

        {current && (
          <div className="flex min-h-0 max-h-[45vh] flex-col rounded-xl bg-white/5 p-4">
            <SubmissionBoard participants={view.participants} revealed={current.revealed} closed={!!expired} result={flagSubmitResult} tone="dark" />
          </div>
        )}

        {view.participants.length > 0 && (
          <div className="min-h-0 flex-1 overflow-auto rounded-xl bg-white/5 p-4">
            <p className="mb-2 flex items-center gap-1.5 text-sm text-white/60">
              <Trophy className="size-4" />
              {done ? "최종 결과" : "점수"}
            </p>
            <FlagScoreTable players={view.participants} history={history} eliminated={eliminated} tone="dark" limit={15} />
          </div>
        )}
      </aside>
    </div>
  )
}

/** 만국기 전광판(큰 화면) */
export function FlagDisplayPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <FlagDisplayRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
