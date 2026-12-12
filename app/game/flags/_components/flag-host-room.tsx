"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { Eye, Lock, Maximize2, Monitor, Play, QrCode, RotateCcw, Trophy, Users, UserX, X } from "lucide-react"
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
import { FLAG_DIFFICULTIES, FLAG_DIFFICULTY_ORDER, generateFlagRound, type FlagDifficulty } from "@/lib/game/flag-memory"
import { describePartyError, partyApi, partyErrorCode, type PartyHostLinks } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, partyPollInterval, stopWhenGone } from "@/lib/game/party/logic"
import type { FlagPuzzle, PartyParticipant } from "@/lib/game/party/types"
import { CopyRow } from "../../_party/copy-row"
import { CloseRoomButton, ListedSwitch } from "../../_party/room-admin"
import { FlagGrid, FlagTimeline, PickCell, RevealCell, stageLabel } from "./flag-board"
import { preloadFlags } from "./flag-image"
import { useReached } from "../../_party/round-clock"
import { SubmissionBoard } from "../../_party/submission-board"
import { configOf, FLAG_BASE_PATH, FLAG_TIME_LIMITS, FlagScoreTable, flagSubmitResult, matchOutcome } from "./online-shared"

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

function FlagHostRoom({ code }: { code: string }) {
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
  const [difficulty, setDifficulty] = useState<FlagDifficulty>("normal")
  const [confusing, setConfusing] = useState(false)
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
        router.replace(`${FLAG_BASE_PATH}/${code}/host`)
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
  const puzzle = (round?.puzzle ?? null) as FlagPuzzle | null
  const history = useMemo(() => view?.history ?? [], [view?.history])
  const ids = useMemo(() => (view?.participants ?? []).map((p) => p.id), [view?.participants])
  // 점수 초기화(새 경기) 뒤에도 남아 있는 지난 경기의 공개된 라운드는 보여 주지 않는다
  const stale = !!round?.revealed && !history.some((h) => h.number === round.number)
  const current = stale ? null : round
  const playing = !!current && !current.revealed
  const outcome = matchOutcome(history, ids)
  const pickOpen = useReached(current && !current.revealed ? current.id : null, current?.pick_ms)
  const seconds = useRemainingSeconds(playing ? current.remaining_ms : null)
  const expired = playing && current.remaining_ms !== null && (current.closed || seconds === 0)
  const allIn = playing && view!.round_participant_count > 0 && view!.submitted_count >= view!.round_participant_count

  // 진행자 화면이 큰 화면에 띄울 국기를 미리 받아 둔다
  useEffect(() => {
    if (puzzle?.grid) void preloadFlags(puzzle.grid)
  }, [puzzle?.grid])

  // 판에 없던 외울 국기는 서버 기록에 남지 않으니, 다음 라운드에서 다시 쓰지 않도록 이 기기에 모아 둔다
  const matchNo = view?.room.match_no
  useEffect(() => {
    if (puzzle?.shown && matchNo !== undefined) rememberSeenShown(code, matchNo, puzzle.shown)
  }, [code, matchNo, puzzle?.shown])

  // 모두 골랐거나 고르기 시간이 끝나면 공개(라운드마다 한 번)
  const autoRevealedRef = useRef<string | null>(null)
  useEffect(() => {
    if (!current || !playing || !pickOpen || !(expired || allIn) || autoRevealedRef.current === current.id) return
    // 표시는 실제로 공개를 요청할 때 남긴다: 기다리는 0.8초 사이 화면이 바뀌어 예약이 취소돼도 다시 걸리게
    const roundId = current.id
    const id = setTimeout(
      () => {
        autoRevealedRef.current = roundId
        void run(() => api.reveal(code))
      },
      allIn ? 800 : 0,
    )
    return () => clearTimeout(id)
  }, [current, playing, pickOpen, expired, allIn, run, api, code])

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
  if (view.room.game !== "flag") return <Message text="다른 게임의 방이에요. 방을 만든 게임 페이지에서 열어 주세요." />

  const settings = view.room.settings
  const joinUrl = origin ? `${origin}${FLAG_BASE_PATH}/${code}` : ""
  const config = configOf(current?.difficulty)
  const nextConfig = FLAG_DIFFICULTIES[difficulty]
  const done = outcome.kind === "done"
  const eliminated = done ? outcome.eliminated : null
  const nameOf = (id: string) => view.participants.find((p) => p.id === id)?.name ?? "?"

  const startRound = () => {
    if (outcome.kind !== "round") return
    // 이번 경기에 이미 나온 국기(외울 국기 + 판)는 되도록 다시 쓰지 않는다
    const used = [...history.flatMap((h) => h.grid ?? []), ...readSeenShown(code, view.room.match_no), ...(puzzle?.shown ?? []), ...(puzzle?.grid ?? [])]
    const r = generateFlagRound(difficulty, Math.random, used, { confusing })
    void run(() =>
      api.openFlagRound(code, {
        difficulty,
        shown: r.shown,
        grid: r.grid,
        overtime: outcome.overtime,
        stageNo: outcome.number,
        participants: outcome.overtime ? outcome.participants : null,
      }),
    )
  }
  const reveal = () => void run(() => api.reveal(code))
  const newMatch = () => void run(() => api.resetScores(code))

  const nextLabel = done ? "경기 끝" : outcome.overtime ? `연장전 ${outcome.number} 시작` : `라운드 ${outcome.number} 시작`
  const controls = (dark: boolean) => (
    <>
      {playing && (
        <Button variant="secondary" onClick={reveal} disabled={busy || !pickOpen}>
          <Eye />
          정답 공개
        </Button>
      )}
      {done ? (
        <Button variant={dark ? "secondary" : "default"} onClick={newMatch} disabled={busy}>
          <RotateCcw />새 경기
        </Button>
      ) : (
        <Button variant={dark ? "secondary" : "default"} onClick={startRound} disabled={busy || playing}>
          <Play />
          {nextLabel}
        </Button>
      )}
    </>
  )

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">만국기 · 진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          {current && <Badge variant={playing ? "default" : "secondary"}>{stageLabel(current)}</Badge>}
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
              <ToggleGroup type="single" variant="outline" size="sm" value={difficulty} onValueChange={(v) => v && setDifficulty(v as FlagDifficulty)}>
                {FLAG_DIFFICULTY_ORDER.map((d) => (
                  <ToggleGroupItem key={d} value={d} className="px-3.5 font-semibold">
                    {FLAG_DIFFICULTIES[d].label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
            <span className="text-xs text-muted-foreground">
              {nextConfig.show}개 × {nextConfig.repeats}번 → {nextConfig.rows}×{nextConfig.cols} 판에 섞인 {nextConfig.picks}개 찾기
              {confusing && ` · 닮은 함정 ${nextConfig.confusers}개`}
            </span>
            <div className="flex items-center gap-2">
              <Switch id="flag-confusing" checked={confusing} onCheckedChange={setConfusing} />
              <Label htmlFor="flag-confusing" className="text-sm font-normal">
                헷갈리는 국기 넣기
              </Label>
            </div>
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
              "relative flex min-h-[min(70vh,620px)] flex-col overflow-hidden rounded-xl bg-[radial-gradient(ellipse_at_50%_35%,#1e293b_0%,#0b1220_70%)] text-white",
              focus && "fixed inset-0 z-[60] min-h-0 rounded-none",
            )}
            role={focus ? "dialog" : undefined}
            aria-modal={focus ? true : undefined}
            aria-label={focus ? "만국기 크게 보기" : undefined}
          >
            <div className="flex h-12 shrink-0 items-center gap-3 px-4 text-sm text-white/70">
              {current && <span className="font-semibold text-white">{stageLabel(current)}</span>}
              {current && <span>난이도 {config.label}</span>}
              {playing && pickOpen && (
                <span>
                  {/* 제출 인원은 아래 제출 현황에 있으니 크게 보기(패널이 안 보임)에서만 */}
                  {focus && `${view.submitted_count} / ${view.round_participant_count}명 제출`}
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
              {!current && (
                <div className="space-y-3 text-center">
                  <p className="text-2xl font-bold">{done ? "경기가 끝났어요" : "참가자가 모이면 라운드를 시작하세요"}</p>
                  <p className="text-sm text-white/60">
                    방 코드 <span className="font-mono text-white">{code}</span> · 지금 {view.participant_count}명
                  </p>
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
                      <p className="text-white/70">각자 휴대폰에서 판에 섞인 앞서 나온 국기 {current.max_picks}개를 찾으세요</p>
                      {puzzle.grid && (
                        <FlagGrid grid={puzzle.grid} cols={config.cols} rows={config.rows}>
                          {(c) => <PickCell code={c} on={false} dim={false} />}
                        </FlagGrid>
                      )}
                    </>
                  )}
                />
              )}

              {current && current.revealed && puzzle?.grid && puzzle.shown && (
                <>
                  <p className="text-white/70">
                    초록 테두리가 판에 섞여 있던 앞서 나온 국기 {current.max_picks}개예요 · 숫자는 고른 사람 수
                    {done && eliminated && <span className="ml-2 font-semibold text-rose-300">· {nameOf(eliminated)}님 탈락</span>}
                  </p>
                  <FlagGrid grid={puzzle.grid} cols={config.cols} rows={config.rows} withNames>
                    {(c) => (
                      <RevealCell
                        code={c}
                        hit={puzzle.shown!.includes(c)}
                        badge={view.participants.filter((p) => p.picks?.includes(c)).length || null}
                      />
                    )}
                  </FlagGrid>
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

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                {done && <Trophy className="size-5 text-amber-500" />}
                {done ? "최종 결과" : "점수"}
              </CardTitle>
              <CardDescription>
                {done
                  ? eliminated
                    ? `${nameOf(eliminated)}님이 탈락했어요. 새 경기를 시작하면 점수가 0점부터 다시 시작해요.`
                    : "경기가 끝났어요"
                  : `정규 ${REGULAR_ROUNDS_TEXT} 합계가 가장 낮은 1명이 탈락해요. 동점이면 그 사람들끼리 연장전을 해요.`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              {view.participants.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">아직 참가자가 없습니다</p>
              ) : (
                <FlagScoreTable players={view.participants} history={history} eliminated={eliminated} />
              )}
            </CardContent>
          </Card>

          {current && (
            <Card>
              <CardContent className="pt-6">
                <SubmissionBoard participants={view.participants} revealed={current.revealed} closed={!!expired} result={flagSubmitResult} className="max-h-96" />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>참가자</CardTitle>
              <CardDescription>
                {!current
                  ? "라운드를 시작하면 누가 골랐는지 위 제출 현황에 보여요"
                  : current.revealed
                    ? "이번 라운드에서 고른 국기와 점수"
                    : "고른 국기는 공개 뒤에 보여요"}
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
                      <span className="text-right text-sm">
                        {!current ? null : !p.in_round ? (
                          <span className="text-muted-foreground">관전</span>
                        ) : current.revealed ? (
                          <PicksSummary picks={p.picks} shown={puzzle?.shown ?? []} points={p.points} />
                        ) : null}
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
                  <CopyRow label="전광판" url={`${origin}${FLAG_BASE_PATH}/${code}/display?key=${links.display_key}`} icon={<Monitor className="size-4" />} />
                  <CopyRow label="진행자" url={`${origin}${FLAG_BASE_PATH}/${code}/host?key=${links.host_secret}`} icon={<Lock className="size-4" />} />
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
                  <Label htmlFor="show-puzzle">참가자 휴대폰에도 국기 보여주기</Label>
                  <Switch
                    id="show-puzzle"
                    checked={settings.show_puzzle}
                    disabled={busy}
                    onCheckedChange={(v) => void run(() => api.updateSettings(code, { show_puzzle: v }))}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  {settings.show_puzzle
                    ? "지나가는 국기가 각자 휴대폰에도 같은 시각에 나와요. 떨어져 있어도 함께할 수 있어요."
                    : "국기는 이 화면(또는 전광판)에만 나오고, 휴대폰은 고르기만 해요."}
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
                  {FLAG_TIME_LIMITS.map((t) => (
                    <ToggleGroupItem key={t} value={String(t)} className="px-2.5">
                      {t === 0 ? "없음" : `${t}초`}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">다음 라운드부터 적용돼요. 모두 고르거나 시간이 끝나면 정답이 자동으로 공개돼요.</p>
              </div>
              <Button variant="outline" size="sm" disabled={busy} onClick={newMatch}>
                <RotateCcw />새 경기(점수 초기화)
              </Button>
              <div className="border-t pt-4">
                <CloseRoomButton code={code} basePath={FLAG_BASE_PATH} onClose={() => api.closeRoom(code)} />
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

const REGULAR_ROUNDS_TEXT = "3라운드"

/** 진행자 기기에 모아 둔 이번 경기의 외울 국기(방·경기가 바뀌면 새로 시작) */
const SEEN_SHOWN_KEY = "game-flags-host-shown"
type SeenShown = { code: string; match: number; codes: string[] }

function readSeenShown(code: string, match: number): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(SEEN_SHOWN_KEY) ?? "null") as SeenShown | null
    return data && data.code === code && data.match === match && Array.isArray(data.codes) ? data.codes : []
  } catch {
    return []
  }
}

function rememberSeenShown(code: string, match: number, shown: string[]) {
  const codes = [...new Set([...readSeenShown(code, match), ...shown])]
  try {
    localStorage.setItem(SEEN_SHOWN_KEY, JSON.stringify({ code, match, codes } satisfies SeenShown))
  } catch {
    // 저장이 안 되면 판에 나온 국기만 피한다
  }
}

function PicksSummary({ picks, shown, points }: { picks: string[] | null; shown: string[]; points: number | null }) {
  if (!picks) return <span className="text-muted-foreground">안 고름</span>
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex gap-0.5">
        {picks.map((c) => (
          <span key={c} className={cn("size-2.5 rounded-full", shown.includes(c) ? "bg-emerald-500" : "bg-rose-400")} />
        ))}
      </span>
      <span className="w-8 font-semibold tabular-nums">{points ?? 0}점</span>
    </span>
  )
}

/** 만국기 진행자 화면 */
export function FlagHostPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <FlagHostRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
