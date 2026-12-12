"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { Check, Eye, Lock, Maximize2, Monitor, QrCode, RotateCcw, Shuffle, Users, UserX, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { usePolling } from "@/lib/buzzer/hooks"
import { broadcastCooldownLeft } from "@/lib/buzzer/logic"
import { describePartyError, partyApi, partyErrorCode, type PartyHostLinks } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { formatDiff, isFatalPartyError, partyPollInterval, stopWhenGone } from "@/lib/game/party/logic"
import type { PartyParticipant } from "@/lib/game/party/types"
import { difficultyLabel, type PartyGameAdapter } from "./adapter"
import { CopyRow } from "./copy-row"
import { CloseRoomButton, ListedSwitch } from "./room-admin"
import { StageOverlay } from "./stage-overlay"
import { answerResult, SubmissionBoard } from "./submission-board"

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

function HostRoom<P>({ adapter, code }: { adapter: PartyGameAdapter<P>; code: string }) {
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
  const [difficulty, setDifficulty] = useState(adapter.defaultDifficulty)
  const [focus, setFocus] = useState(false)
  const [stageQr, setStageQr] = useState(true)
  const [kickTarget, setKickTarget] = useState<PartyParticipant | null>(null)

  // ?key= 로 들어오면 진행자 권한을 가져온 뒤 주소에서 key 를 지운다
  useEffect(() => {
    if (!secret) return
    let cancelled = false
    api
      .claimHost(code, secret)
      .then(() => {
        if (cancelled) return
        setClaimed(true)
        router.replace(`${adapter.basePath}/${code}/host`)
      })
      .catch((e) => !cancelled && setClaimError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, secret, router, adapter.basePath])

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

  // 크게 보기는 Esc 로 닫는다
  useEffect(() => {
    if (!focus) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setFocus(false)
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [focus])

  // 방 전체 신호를 보내는 조작은 1초 간격을 둔다. 빨리 누르면 기다렸다가 보낸다.
  const lastBroadcastRef = useRef<number | null>(null)
  const run = useCallback(
    async (action: () => Promise<unknown>, broadcast = true) => {
      setBusy(true)
      setActionError("")
      try {
        if (broadcast) {
          const wait = broadcastCooldownLeft(lastBroadcastRef.current, Date.now())
          if (wait > 0) await new Promise((r) => setTimeout(r, wait))
          lastBroadcastRef.current = Date.now()
        }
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
  const seconds = useRemainingSeconds(round && !round.revealed ? round.remaining_ms : null)
  const expired = !!round && !round.revealed && round.remaining_ms !== null && (round.closed || seconds === 0)

  // 제한 시간이 끝나면 바로 정답을 공개한다(문제마다 한 번)
  const autoRevealedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!expired || !round || autoRevealedRef.current === round.id) return
    autoRevealedRef.current = round.id
    void run(() => api.reveal(code))
  }, [expired, round, run, api, code])

  const puzzle = useMemo(() => (round ? adapter.parse(round.puzzle) : null), [round, adapter])

  const errorCode = partyErrorCode(error)
  if (claimError || isFatalPartyError(errorCode)) {
    const text =
      claimError ||
      (errorCode === "not_host"
        ? "진행자 권한이 없습니다. 다른 기기에서 진행자 링크를 열었다면 그 기기에서 진행해 주세요."
        : describePartyError(error))
    return <Message text={text} basePath={adapter.basePath} name={adapter.name} />
  }

  if (!view) {
    return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">방 정보를 불러오는 중...</div>
  }

  if (view.room.game !== adapter.id) {
    return <Message text="다른 게임의 방이에요. 방을 만든 게임 페이지에서 열어 주세요." basePath={adapter.basePath} name={adapter.name} />
  }

  const settings = view.room.settings
  const joinUrl = origin ? `${origin}${adapter.basePath}/${code}` : ""
  const revealed = !!round?.revealed
  const playing = !!round && !revealed
  const Board = adapter.Board
  const Solution = adapter.Solution

  const newPuzzle = () => {
    const next = adapter.generate(difficulty, puzzle)
    void run(() => api.openRound(code, difficulty, adapter.serialize(next)))
  }
  const reveal = () => void run(() => api.reveal(code))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">{adapter.name} · 진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          {round && (
            <Badge variant={playing ? "default" : "secondary"}>
              Round {round.number} · {revealed ? "공개됨" : expired ? "마감" : "답 받는 중"}
            </Badge>
          )}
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
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">난이도</span>
              <ToggleGroup type="single" variant="outline" size="sm" value={difficulty} onValueChange={(v) => v && setDifficulty(v)}>
                {adapter.difficulties.map((d) => (
                  <ToggleGroupItem key={d.id} value={d.id} className="px-3.5 font-semibold">
                    {d.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setFocus(true)}>
                <Maximize2 />
                크게 보기
              </Button>
              <Button variant="secondary" onClick={reveal} disabled={busy || !playing}>
                <Eye />
                정답 공개
              </Button>
              <Button onClick={newPuzzle} disabled={busy}>
                <Shuffle />
                {round ? "새 문제" : "문제 내기"}
              </Button>
            </div>
          </div>

          {/* 크게 보기에서도 같은 판을 그대로 쓰도록, 감싸는 상자만 화면 전체로 바꾼다 */}
          <div
            className={cn(focus && "fixed inset-0 z-[60] flex flex-col bg-[#0b1220] text-white")}
            role={focus ? "dialog" : undefined}
            aria-modal={focus ? true : undefined}
            aria-label={focus ? `${adapter.name} 크게 보기` : undefined}
          >
            {focus && (
              <div className="flex h-14 shrink-0 items-center gap-3 px-4">
                <span className="font-semibold">{adapter.title}</span>
                <span className="font-mono text-white/70">{code}</span>
                {round && (
                  <span className="text-sm text-white/70">
                    {view.submitted_count} / {view.participant_count}명 제출
                  </span>
                )}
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
                  {playing && (
                    <Button variant="secondary" onClick={reveal} disabled={busy}>
                      <Eye />
                      정답 공개
                    </Button>
                  )}
                  <Button variant="secondary" onClick={newPuzzle} disabled={busy}>
                    <Shuffle />
                    {round ? "새 문제" : "문제 내기"}
                  </Button>
                  <Button variant="ghost" size="icon" className="text-white hover:bg-white/10 hover:text-white" onClick={() => setFocus(false)} aria-label="크게 보기 닫기">
                    <X />
                  </Button>
                </div>
              </div>
            )}
            <Board puzzle={puzzle} className={focus ? "mx-4 mb-4 min-h-0 flex-1" : "aspect-[4/3] w-full"}>
              <StageOverlay
                round={round?.number}
                difficulty={difficultyLabel(adapter, round?.difficulty)}
                seconds={playing ? seconds : null}
                answer={round?.answer}
                timeUp={revealed && round?.remaining_ms !== null}
                waiting={expired}
              />
              {!round && (
                <div className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-lg font-semibold sm:text-xl">참가자가 모이면 문제를 내세요</p>
                  <p className="text-sm text-white/60">
                    방 코드 <span className="font-mono text-white">{code}</span> · 지금 {view.participant_count}명
                  </p>
                </div>
              )}
              {focus && stageQr && joinUrl && (
                <div className="absolute bottom-4 right-4 z-10 flex flex-col items-center gap-1.5 rounded-xl bg-white p-2.5 text-xs font-medium text-slate-700 shadow-lg">
                  <QRCodeSVG value={joinUrl} size={128} marginSize={0} aria-label="참여 QR 코드" />
                  <span className="font-mono">{code}</span>
                </div>
              )}
            </Board>
          </div>

          {round && (
            <Card>
              <CardContent className="pt-6">
                <SubmissionBoard participants={view.participants} revealed={revealed} closed={!!expired} result={answerResult} className="max-h-96" />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>참가자 · 답</CardTitle>
              <CardDescription>
                {!round
                  ? "문제를 내면 누가 답을 냈는지 위 제출 현황에 보여요"
                  : revealed
                    ? `정답 ${round.answer}개 · 맞힌 사람 ${view.participants.filter((p) => p.correct).length}명`
                    : "답 내용은 공개 후에 보여요"}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {view.participants.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">아직 참가자가 없습니다</p>
              ) : (
                <ul className="divide-y">
                  {view.participants.map((p, i) => (
                    <li key={p.id} className="flex items-center gap-3 py-2">
                      <span className="w-6 text-right font-mono text-sm text-muted-foreground">{i + 1}</span>
                      <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                      <span className="w-12 text-right text-sm tabular-nums text-muted-foreground">{p.score}점</span>
                      <span className="w-28 text-right text-sm">
                        <AnswerStatus participant={p} round={round} />
                      </span>
                      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={() => setKickTarget(p)} aria-label={`${p.name} 내보내기`}>
                        <UserX className="size-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          {revealed && puzzle && <Solution puzzle={puzzle} />}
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
                  <CopyRow label="전광판" url={`${origin}${adapter.basePath}/${code}/display?key=${links.display_key}`} icon={<Monitor className="size-4" />} />
                  <CopyRow label="진행자" url={`${origin}${adapter.basePath}/${code}/host?key=${links.host_secret}`} icon={<Lock className="size-4" />} />
                  <p className="text-xs text-muted-foreground">진행자 링크를 연 기기가 진행자가 됩니다. 다른 사람에게 공유하지 마세요.</p>
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>방 설정</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <ListedSwitch listed={settings.listed} disabled={busy} onChange={(v) => void run(() => api.updateSettings(code, { listed: v }))} />
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="show-puzzle">{adapter.showPuzzleLabel}</Label>
                  <Switch
                    id="show-puzzle"
                    checked={settings.show_puzzle}
                    disabled={busy}
                    onCheckedChange={(v) => void run(() => api.updateSettings(code, { show_puzzle: v }))}
                  />
                </div>
                <p className="text-xs text-muted-foreground">{settings.show_puzzle ? adapter.showPuzzleOn : adapter.showPuzzleOff}</p>
              </div>
              <div className="space-y-1.5">
                <Label>제한 시간</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(settings.time_limit)}
                  disabled={busy}
                  onValueChange={(v) => v && void run(() => api.updateSettings(code, { time_limit: Number(v) }))}
                >
                  {adapter.timeLimits.map((t) => (
                    <ToggleGroupItem key={t} value={String(t)} className="px-2.5">
                      {t === 0 ? "없음" : `${t}초`}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">다음 문제부터 적용돼요. 시간이 끝나면 정답이 자동으로 공개돼요.</p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy || view.participants.every((p) => p.score === 0)}
                onClick={() => void run(() => api.resetScores(code))}
              >
                <RotateCcw />
                점수 초기화
              </Button>
              <div className="border-t pt-4">
                <CloseRoomButton code={code} basePath={adapter.basePath} onClose={() => api.closeRoom(code)} />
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

function AnswerStatus({ participant: p, round }: { participant: PartyParticipant; round: { revealed: boolean; answer: number | null } | null }) {
  // 진행 중 제출 여부·시간은 위 "제출 현황"에서 보여 준다
  if (!round || !round.revealed) return null
  if (p.answer === null) return <span className="text-muted-foreground">무응답</span>
  if (p.correct)
    return (
      <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
        <Check className="size-4" />
        {p.answer}
      </span>
    )
  return (
    <span className="tabular-nums">
      <span className="text-muted-foreground line-through">{p.answer}</span>{" "}
      <span className="text-rose-600 dark:text-rose-400">({round.answer !== null ? formatDiff(p.answer, round.answer) : ""})</span>
    </span>
  )
}

/** 진행자 화면(문제 내기, 정답 공개, 제출 현황, 참여 링크, 방 설정) */
export function PartyHostPage<P>({ adapter, code }: { adapter: PartyGameAdapter<P>; code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <HostRoom adapter={adapter} code={code.toUpperCase()} />
    </Suspense>
  )
}
