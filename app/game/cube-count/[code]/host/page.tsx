"use client"

import { Suspense, use, useCallback, useEffect, useMemo, useRef, useState } from "react"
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
import { DIFFICULTIES, DIFFICULTY_ORDER, generatePile, pileKey, type Difficulty } from "@/lib/game/cube-count"
import { cubeApi, cubeErrorCode, describeCubeError, type CubeHostLinks } from "@/lib/game/cube-online/api"
import { useRemainingSeconds } from "@/lib/game/cube-online/hooks"
import { cubePollInterval, formatDiff, isFatalCubeError, pileFromHeights } from "@/lib/game/cube-online/logic"
import type { CubeParticipant } from "@/lib/game/cube-online/types"
import { CopyRow } from "../../_components/copy-row"
import { CubeStage } from "../../_components/cube-stage"
import { SolutionCard } from "../../_components/solution-card"
import { StageOverlay } from "../../_components/stage-overlay"

const TIME_LIMITS = [0, 15, 30, 60, 90]
const ROTATE_SPEED = 0.4

function HostRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const secret = searchParams.get("key")
  const api = useMemo(() => cubeApi("host"), [])

  const [claimed, setClaimed] = useState(!secret)
  const [claimError, setClaimError] = useState("")
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState(false)
  const [links, setLinks] = useState<CubeHostLinks | null>(null)
  const [origin, setOrigin] = useState("")
  const [difficulty, setDifficulty] = useState<Difficulty>("normal")
  const [focus, setFocus] = useState(false)
  const [stageQr, setStageQr] = useState(true)
  const [kickTarget, setKickTarget] = useState<CubeParticipant | null>(null)

  // ?key= 로 들어오면 진행자 권한을 가져온 뒤 주소에서 key 를 지운다
  useEffect(() => {
    if (!secret) return
    let cancelled = false
    api
      .claimHost(code, secret)
      .then(() => {
        if (cancelled) return
        setClaimed(true)
        router.replace(`/game/cube-count/${code}/host`)
      })
      .catch((e) => !cancelled && setClaimError(describeCubeError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, secret, router])

  const fetcher = useCallback((known?: number) => api.getRoomView(code, known), [api, code])
  const { data: view, error, refresh } = usePolling(fetcher, (last) => cubePollInterval(last?.round ?? null), claimed)

  const isHost = !!view && cubeErrorCode(error) !== "not_host"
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
        setActionError(describeCubeError(e))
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

  const pile = useMemo(() => pileFromHeights(round?.heights), [round?.heights])

  const errorCode = cubeErrorCode(error)
  if (claimError || isFatalCubeError(errorCode)) {
    const message =
      claimError ||
      (errorCode === "not_host"
        ? "진행자 권한이 없습니다. 다른 기기에서 진행자 링크를 열었다면 그 기기에서 진행해 주세요."
        : describeCubeError(error))
    return (
      <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-lg">{message}</p>
        <Button asChild variant="outline">
          <Link href="/game/cube-count">큐브 세기로 가기</Link>
        </Button>
      </div>
    )
  }

  if (!view) {
    return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">방 정보를 불러오는 중...</div>
  }

  const settings = view.room.settings
  const joinUrl = origin ? `${origin}/game/cube-count/${code}` : ""
  const revealed = !!round?.revealed

  const newPuzzle = () => {
    const avoid = pile ? pileKey(pile) : undefined
    const next = generatePile(difficulty, Math.random, avoid)
    void run(() => api.openRound(code, difficulty, next.heights))
  }
  const reveal = () => void run(() => api.reveal(code))

  const playing = !!round && !revealed

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">큐브 세기 · 진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          {round && <Badge variant={playing ? "default" : "secondary"}>Round {round.number} · {revealed ? "공개됨" : expired ? "마감" : "답 받는 중"}</Badge>}
        </div>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="h-4 w-4" />
          {view.participant_count} / {settings.max_participants}명
        </span>
      </div>

      {(actionError || (!!error && !isFatalCubeError(errorCode))) && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {actionError || "서버와 연결이 불안정합니다. 잠시 후 자동으로 다시 시도합니다."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
            <div className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">난이도</span>
              <ToggleGroup type="single" variant="outline" size="sm" value={difficulty} onValueChange={(v) => v && setDifficulty(v as Difficulty)}>
                {DIFFICULTY_ORDER.map((d) => (
                  <ToggleGroupItem key={d} value={d} className="px-3.5 font-semibold">
                    {DIFFICULTIES[d].label}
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

          {/* 크게 보기에서도 같은 판(캔버스)을 그대로 쓰도록, 감싸는 상자만 화면 전체로 바꾼다 */}
          <div
            className={cn(focus && "fixed inset-0 z-[60] flex flex-col bg-[#0b1220] text-white")}
            role={focus ? "dialog" : undefined}
            aria-modal={focus ? true : undefined}
            aria-label={focus ? "큐브 세기 크게 보기" : undefined}
          >
            {focus && (
              <div className="flex h-14 shrink-0 items-center gap-3 px-4">
                <span className="font-semibold">Cube Count</span>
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
            <CubeStage pile={pile} speed={ROTATE_SPEED} className={focus ? "mx-4 mb-4 min-h-0 flex-1" : "aspect-[4/3] w-full"}>
              <StageOverlay
                round={round?.number}
                difficulty={round?.difficulty}
                seconds={playing ? seconds : null}
                total={round?.total}
                timeUp={revealed && round?.remaining_ms !== null}
                waiting={expired}
              />
              {!round && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <p className="text-lg font-semibold sm:text-xl">참가자가 모이면 문제를 내세요</p>
                  <p className="text-sm text-white/60">방 코드 <span className="font-mono text-white">{code}</span> · 지금 {view.participant_count}명</p>
                </div>
              )}
              {focus && stageQr && joinUrl && (
                <div className="absolute bottom-4 right-4 flex flex-col items-center gap-1.5 rounded-xl bg-white p-2.5 text-xs font-medium text-slate-700 shadow-lg">
                  <QRCodeSVG value={joinUrl} size={128} marginSize={0} aria-label="참여 QR 코드" />
                  <span className="font-mono">{code}</span>
                </div>
              )}
            </CubeStage>
          </div>

          <Card>
            <CardHeader>
              <CardTitle>참가자 · 답</CardTitle>
              <CardDescription>
                {!round
                  ? "문제를 내면 누가 답을 냈는지 여기에 보여요"
                  : revealed
                    ? `정답 ${round.total}개 · 맞힌 사람 ${view.participants.filter((p) => p.correct).length}명`
                    : `${view.submitted_count} / ${view.participant_count}명 제출 · 답 내용은 공개 후에 보여요`}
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

          {revealed && pile && <SolutionCard pile={pile} />}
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
                  <CopyRow label="전광판" url={`${origin}/game/cube-count/${code}/display?key=${links.display_key}`} icon={<Monitor className="size-4" />} />
                  <CopyRow label="진행자" url={`${origin}/game/cube-count/${code}/host?key=${links.host_secret}`} icon={<Lock className="size-4" />} />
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
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-3">
                  <Label htmlFor="show-pile">참가자 휴대폰에도 큐브 보여주기</Label>
                  <Switch
                    id="show-pile"
                    checked={settings.show_pile}
                    disabled={busy}
                    onCheckedChange={(v) => void run(() => api.updateSettings(code, { show_pile: v }))}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {settings.show_pile
                    ? "각자 휴대폰에서 회전하는 큐브를 보며 풀어요. 떨어져 있어도 함께할 수 있어요."
                    : "큐브는 이 화면(또는 전광판)에만 나오고, 휴대폰은 답 입력만 해요. 정답 공개 전에는 큐브 모양이 휴대폰으로 가지 않아요."}
                </p>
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
                  {TIME_LIMITS.map((t) => (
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

function AnswerStatus({ participant: p, round }: { participant: CubeParticipant; round: { revealed: boolean; total: number | null } | null }) {
  if (!round) return null
  if (!round.revealed) {
    return p.submitted ? (
      <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
        <Check className="size-4" />
        제출
      </span>
    ) : (
      <span className="text-muted-foreground">대기</span>
    )
  }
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
      <span className="text-rose-600 dark:text-rose-400">({round.total !== null ? formatDiff(p.answer, round.total) : ""})</span>
    </span>
  )
}

export default function CubeHostPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params)
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <HostRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
