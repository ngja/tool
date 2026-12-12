"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { Eye, Lock, Maximize2, Monitor, Play, QrCode, RotateCcw, Users, UserX, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { usePolling } from "@/lib/buzzer/hooks"
import { broadcastCooldownLeft } from "@/lib/buzzer/logic"
import { generatePokerRound } from "@/lib/game/memory-poker"
import { describePartyError, partyApi, partyErrorCode, type PartyHostLinks } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, partyPollInterval, stopWhenGone } from "@/lib/game/party/logic"
import type { PartyParticipant, PokerPuzzle } from "@/lib/game/party/types"
import { CopyRow } from "../../_party/copy-row"
import { CloseRoomButton, ListedSwitch } from "../../_party/room-admin"
import { useReached } from "../../_party/round-clock"
import { PokerBoard, SharedCards } from "./poker-board"
import { SubmissionBoard } from "../../_party/submission-board"
import { FACE_DOWN, fullRound, POKER_BASE_PATH, POKER_TIME_LIMITS, PokerResultList, PokerRevealBoard, PokerStandings, pokerSubmitResult, PokerTimeline } from "./poker-online"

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

function PokerHostRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const secret = searchParams.get("key")
  const api = useMemo(() => partyApi("host"), [])

  const [claimed, setClaimed] = useState(!secret)
  const [claimError, setClaimError] = useState("")
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState(false)
  const [links, setLinks] = useState<PartyHostLinks | null>(null)
  const [origin, setOrigin] = useState("")
  const [focus, setFocus] = useState(false)
  const [stageQr, setStageQr] = useState(true)
  const [kickTarget, setKickTarget] = useState<PartyParticipant | null>(null)

  useEffect(() => {
    if (!secret) return
    let cancelled = false
    api
      .claimHost(code, secret)
      .then(() => {
        if (cancelled) return
        setClaimed(true)
        router.replace(`${POKER_BASE_PATH}/${code}/host`)
      })
      .catch((e) => !cancelled && setClaimError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, secret, router])

  const fetcher = useCallback((known?: number) => api.getRoomView(code, known), [api, code])
  const { data: view, error, refresh } = usePolling(fetcher, (last) => partyPollInterval(last?.round ?? null), claimed, stopWhenGone)

  const isHost = !!view && partyErrorCode(error) !== "not_host"
  useEffect(() => {
    if (!isHost || links) return
    let cancelled = false
    api
      .getHostLinks(code)
      .then((l) => {
        if (cancelled) return
        setLinks(l)
        setOrigin(window.location.origin)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [api, code, isHost, links])

  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFocus(false)
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [focus])

  const lastBroadcastRef = useRef<number | null>(null)
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      setBusy(true)
      setActionError("")
      try {
        const wait = broadcastCooldownLeft(lastBroadcastRef.current, Date.now())
        if (wait > 0) await new Promise((r) => setTimeout(r, wait))
        lastBroadcastRef.current = Date.now()
        await action()
      } catch (e) {
        setActionError(describePartyError(e))
      } finally {
        setBusy(false)
        refresh()
      }
    },
    [refresh],
  )

  const round = view?.round ?? null
  const puzzle = (round?.puzzle ?? null) as PokerPuzzle | null
  const playing = !!round && !round.revealed
  const pickOpen = useReached(round && !round.revealed ? round.id : null, round?.pick_ms)
  const seconds = useRemainingSeconds(playing ? round.remaining_ms : null)
  const expired = playing && round.remaining_ms !== null && (round.closed || seconds === 0)
  const allIn = playing && view!.participant_count > 0 && view!.submitted_count >= view!.participant_count

  // 모두 골랐거나 고르기 시간이 끝나면 공개(라운드마다 한 번)
  const autoRevealedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!round || !playing || !pickOpen || !(expired || allIn) || autoRevealedRef.current === round.id) return
    // 표시는 실제로 공개를 요청할 때 남긴다: 기다리는 0.8초 사이 화면이 바뀌어 예약이 취소돼도 다시 걸리게
    const roundId = round.id
    const id = setTimeout(
      () => {
        autoRevealedRef.current = roundId
        void run(() => api.reveal(code))
      },
      allIn ? 800 : 0,
    )
    return () => clearTimeout(id)
  }, [round, playing, pickOpen, expired, allIn, run, api, code])

  const errorCode = partyErrorCode(error)
  if (claimError || isFatalPartyError(errorCode)) {
    return (
      <Message
        text={
          claimError ||
          (errorCode === "not_host" ? "진행자 권한이 없습니다. 다른 기기에서 진행자 링크를 열었다면 그 기기에서 진행해 주세요." : describePartyError(error))
        }
      />
    )
  }
  if (!view) return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">방 정보를 불러오는 중...</div>
  if (view.room.game !== "poker") return <Message text="다른 게임의 방이에요. 방을 만든 게임 페이지에서 열어 주세요." />

  const settings = view.room.settings
  const joinUrl = origin ? `${origin}${POKER_BASE_PATH}/${code}` : ""
  const revealed = round?.revealed ? fullRound(puzzle) : null
  const entries = view.participants.map((p) => ({ id: p.id, name: p.name, picks: p.picks, points: p.points }))
  const roundLabel = round ? `${round.number}번째 판` : ""

  const startRound = () => void run(() => api.openPokerRound(code, generatePokerRound()))
  const reveal = () => void run(() => api.reveal(code))

  const controls = (dark: boolean) => (
    <>
      {playing && (
        <Button variant="secondary" onClick={reveal} disabled={busy || !pickOpen}>
          <Eye />
          공개
        </Button>
      )}
      <Button variant={dark ? "secondary" : "default"} onClick={startRound} disabled={busy || playing}>
        <Play />
        {round ? "다음 판 시작" : "첫 판 시작"}
      </Button>
    </>
  )

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">기억 포커 · 진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          {round && <Badge variant={playing ? "default" : "secondary"}>{roundLabel}</Badge>}
        </div>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="h-4 w-4" />
          {view.participant_count} / {settings.max_participants}명
        </span>
      </div>

      {(actionError || (!!error && !isFatalPartyError(errorCode))) && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {actionError || "서버와 연결이 불안정합니다. 잠시 후 자동으로 다시 시도합니다."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
            <span className="text-sm text-muted-foreground">16장 20초 → 공유 카드 3장 → 두 자리 고르기 · 가장 높은 족보가 1점(동점은 모두)</span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setFocus(true)}>
                <Maximize2 />
                크게 보기
              </Button>
              {controls(false)}
            </div>
          </div>

          <div
            className={cn(
              "relative flex min-h-[min(78vh,720px)] flex-col overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] text-white",
              focus && "fixed inset-0 z-[60] min-h-0 rounded-none",
            )}
            role={focus ? "dialog" : undefined}
            aria-modal={focus ? true : undefined}
            aria-label={focus ? "기억 포커 크게 보기" : undefined}
          >
            <div className="flex h-12 shrink-0 items-center gap-3 px-4 text-sm text-white/70">
              {round && <span className="font-semibold text-white">{roundLabel}</span>}
              {playing && pickOpen && (
                <span>
                  {/* 제출 인원은 아래 제출 현황에 있으니 크게 보기(패널이 안 보임)에서만 */}
                  {focus && `${view.submitted_count} / ${view.participant_count}명 제출`}
                  {focus && seconds !== null && " · "}
                  {seconds !== null && `${seconds}초`}
                </span>
              )}
              {focus && (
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
                  {controls(true)}
                  <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setFocus(false)} aria-label="크게 보기 닫기">
                    <X />
                  </Button>
                </div>
              )}
            </div>

            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-4 pb-6">
              {!round && (
                <div className="space-y-3 text-center">
                  <p className="text-2xl font-bold">참가자가 모이면 첫 판을 시작하세요</p>
                  <p className="text-sm text-white/60">
                    방 코드 <span className="font-mono text-white">{code}</span> · 지금 {view.participant_count}명
                  </p>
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
                      <p className="text-white/70">각자 휴대폰에서 두 자리를 고르세요</p>
                      <PokerBoard cards={FACE_DOWN} reserve="18rem" />
                    </>
                  )}
                />
              )}

              {revealed && (
                <>
                  <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
                    <SharedCards cards={revealed.shared} />
                    <span className="text-sm text-white/70">노란 테두리 = 가장 좋은 두 자리 · 숫자 = 고른 사람 수</span>
                  </div>
                  <div className="flex w-full flex-col items-center gap-4 lg:flex-row lg:items-start lg:justify-center">
                    <PokerRevealBoard round={revealed} entries={entries} reserve="18rem" />
                    {/* 크게 보기에서도 누가 이겼는지 보이도록 판 옆(좁으면 아래)에 각자의 패 */}
                    <div className="w-full max-w-sm rounded-lg bg-white/5 p-3">
                      <PokerResultList round={revealed} entries={entries} tone="dark" limit={12} />
                    </div>
                  </div>
                </>
              )}

              {focus && stageQr && joinUrl && (
                <div className="absolute bottom-4 right-4 z-10 flex flex-col items-center gap-1.5 rounded-xl bg-white p-2.5 text-xs font-medium text-slate-700 shadow-lg">
                  <QRCodeSVG value={joinUrl} size={112} marginSize={0} aria-label="참여 QR 코드" />
                  <span className="font-mono">{code}</span>
                </div>
              )}
            </div>
          </div>

          {round && (
            <Card>
              <CardContent className="pt-6">
                <SubmissionBoard participants={view.participants} revealed={!!round.revealed} closed={!!expired} result={pokerSubmitResult} className="max-h-96" />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>참가자</CardTitle>
              <CardDescription>
                {!round
                  ? "판을 시작하면 누가 골랐는지 위 제출 현황에 보여요"
                  : round.revealed
                    ? "점수 순"
                    : "고른 카드는 공개 뒤에 보여요"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {view.participants.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">아직 참가자가 없습니다</p>
              ) : (
                <ul className="divide-y">
                  {view.participants.map((p) => (
                    <li key={p.id} className="flex items-center gap-3 py-2">
                      <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                      <span className="w-12 text-right font-semibold tabular-nums">{p.score}점</span>
                      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={() => setKickTarget(p)} aria-label={`${p.name} 내보내기`}>
                        <UserX className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>참여 링크</CardTitle>
              <CardDescription>QR을 찍거나 방 코드 {code} 를 입력해 들어와요</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {joinUrl && (
                <div className="flex justify-center">
                  <div className="inline-flex rounded-xl bg-white p-3">
                    <QRCodeSVG value={joinUrl} size={160} marginSize={0} aria-label="참여 QR 코드" />
                  </div>
                </div>
              )}
              {links && origin && (
                <div className="space-y-2">
                  <CopyRow label="참여자" url={joinUrl} icon={<Users className="size-4" />} />
                  <CopyRow label="전광판" url={`${origin}${POKER_BASE_PATH}/${code}/display?key=${links.display_key}`} icon={<Monitor className="size-4" />} />
                  <CopyRow label="진행자" url={`${origin}${POKER_BASE_PATH}/${code}/host?key=${links.host_secret}`} icon={<Lock className="size-4" />} />
                  <p className="text-xs text-muted-foreground">진행자 링크를 연 기기가 진행자가 됩니다. 다른 사람에게 공유하지 마세요.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {view.participants.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>순위</CardTitle>
              </CardHeader>
              <CardContent>
                <PokerStandings players={view.participants} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>방 설정</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <ListedSwitch listed={settings.listed} disabled={busy} onChange={(v) => void run(() => api.updateSettings(code, { listed: v }))} />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="show-puzzle">참가자 휴대폰에도 카드 보여주기</Label>
                  <Switch
                    id="show-puzzle"
                    checked={settings.show_puzzle}
                    disabled={busy}
                    onCheckedChange={(v) => void run(() => api.updateSettings(code, { show_puzzle: v }))}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {settings.show_puzzle
                    ? "외우는 20초 동안 16장이 각자 휴대폰에도 나와요. 떨어져 있어도 함께할 수 있어요."
                    : "16장은 이 화면(또는 전광판)에만 나오고, 휴대폰은 고르기만 해요."}
                </p>
              </div>
              <div className="space-y-1.5">
                <Label>고르기 제한 시간</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(settings.time_limit)}
                  disabled={busy}
                  onValueChange={(v) => v && void run(() => api.updateSettings(code, { time_limit: Number(v) }))}
                >
                  {POKER_TIME_LIMITS.map((t) => (
                    <ToggleGroupItem key={t} value={String(t)} className="px-2.5">
                      {t === 0 ? "없음" : `${t}초`}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">다음 판부터 적용돼요. 모두 고르거나 시간이 끝나면 자동으로 공개돼요.</p>
              </div>
              <Button variant="outline" size="sm" disabled={busy} onClick={() => void run(() => api.resetScores(code))}>
                <RotateCcw />
                점수 초기화
              </Button>
              <div className="border-t pt-4">
                <CloseRoomButton code={code} basePath={POKER_BASE_PATH} onClose={() => api.closeRoom(code)} />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <Dialog open={!!kickTarget} onOpenChange={(open) => !open && setKickTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>참가자 내보내기</DialogTitle>
            <DialogDescription>{kickTarget?.name} 님을 방에서 내보낼까요? 같은 기기로는 다시 들어올 수 없어요.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKickTarget(null)}>
              취소
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const target = kickTarget
                setKickTarget(null)
                if (target) void run(() => api.kick(target.id))
              }}
            >
              내보내기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** 기억 포커 진행자 화면 */
export function PokerHostPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <PokerHostRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
