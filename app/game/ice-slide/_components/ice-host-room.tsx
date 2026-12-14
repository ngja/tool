"use client"

// 얼음판 대소동 진행자 화면: 진행자 링크 claim, 설정·시작, 라운드 규칙(특수 타일 개수·보너스), 라운드 열기(목표·타일 뽑기 + 최단 해), 넘기기·마감·건너뛰기, 마감 tick, 최적해, 방 관리
import { Suspense, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { ChevronDown, FastForward, Gavel, Lock, Maximize2, Monitor, Play, SkipForward, Users, UserX, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { broadcastCooldownLeft } from "@/lib/buzzer/logic"
import { DEMO_SECS, generateBoard, SOLVE_MAX_DEPTH, TARGET_COUNTS, TILE_MAX, type Board, type PositionMode, type TileCounts } from "@/lib/game/ice-slide"
import { ANIMAL_NAMES, bonusLabel, engineBoard, ICE_BASE_PATH, prepareRound, resultLine, rulesOf, targetLabel, type RoundRules } from "@/lib/game/ice-slide-online"
import { describePartyError, partyApi, partyErrorCode, type PartyHostLinks } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, stopWhenGone } from "@/lib/game/party/logic"
import type { IceBid, IceBoard, IceHostView, IceRound } from "@/lib/game/party/types"
import { CopyRow } from "../../_party/copy-row"
import { CloseRoomButton, ListedSwitch } from "../../_party/room-admin"
import { Animal, TargetIcon } from "./animals"
import { IceBigBoard } from "./ice-big-board"
import { IceBoardSvg } from "./ice-board"
import { RuleBadges, SlopeShape, SnowShape, TileChip, TunnelShape } from "./tiles"
import { useDeadlineTick } from "./use-deadline-tick"
import { solveInWorker } from "./use-solver"

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
const stopOn = (e: unknown) => stopWhenGone(e) || partyErrorCode(e) === "invalid_game"
const DIR_ARROWS = ["↑", "→", "↓", "←"] as const
const MODE_LABELS: Record<PositionMode, string> = { carry: "이어가기", random: "매 라운드 무작위" }

function Message({ text }: { text: string }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg">{text}</p>
      <Button asChild variant="outline">
        <Link href={ICE_BASE_PATH}>얼음판 대소동으로 가기</Link>
      </Button>
    </div>
  )
}

function IceHostRoom({ code }: { code: string }) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const secret = searchParams.get("key")
  const api = useMemo(() => partyApi("host"), [])

  const [claimed, setClaimed] = useState(!secret)
  const [claimError, setClaimError] = useState("")
  const [actionError, setActionError] = useState("")
  const [busy, setBusy] = useState(false)
  const [solving, setSolving] = useState(false)
  const [links, setLinks] = useState<PartyHostLinks | null>(null)
  const [origin, setOrigin] = useState("")
  const [focus, setFocus] = useState(false)
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string } | null>(null)

  useEffect(() => {
    if (!secret) return
    let cancelled = false
    api
      .claimHost(code, secret)
      .then(() => {
        if (cancelled) return
        setClaimed(true)
        router.replace(`${ICE_BASE_PATH}/${code}/host`)
      })
      .catch((e) => !cancelled && setClaimError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, secret, router])

  // 입찰·시연 중 0.7초(크게 보기에서 입찰과 시연 이동을 바로 보여 주려고), 그 밖의 게임 중 2초, 그 밖 3초. 중간에 들어온 참가자도 목록에 계속 반영된다
  const fetcher = useCallback(() => api.getIceHostView(code), [api, code])
  const { data: view, error, refresh } = usePolling<IceHostView>(fetcher, hostPollMs, claimed, stopOn)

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

  // 알림(broadcast)을 보내는 호출 사이에 간격을 둔다
  const lastBroadcastRef = useRef<number | null>(null)
  const waitCooldown = useCallback(async () => {
    const wait = broadcastCooldownLeft(lastBroadcastRef.current, Date.now())
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    lastBroadcastRef.current = Date.now()
  }, [])

  // 진행자 동작은 한 번에 하나(두 번 눌러도 한 번만)
  const busyRef = useRef(false)
  const run = useCallback(
    async (action: () => Promise<unknown>) => {
      if (busyRef.current) return
      busyRef.current = true
      setBusy(true)
      setActionError("")
      try {
        await waitCooldown()
        await action()
      } catch (e) {
        setActionError(describePartyError(e))
      } finally {
        busyRef.current = false
        setBusy(false)
        refresh()
      }
    },
    [refresh, waitCooldown],
  )

  // 라운드 열기: 목표·시작 배치·특수 타일을 뽑고 워커로 최단 해를 구해 보낸다(해가 없으면 타일만 다시 뽑아 몇 번 더).
  // 같은 번호를 다시 보내면 서버가 무시하므로 재시도해도 안전
  const openRound = useCallback(
    async (b: IceBoard, number: number, rules: RoundRules) => {
      if (!b.walls || !b.targets) return
      setSolving(true)
      let plan: Awaited<ReturnType<typeof prepareRound>>
      try {
        plan = await prepareRound(b, rules.counts, solveInWorker)
      } finally {
        setSolving(false)
      }
      await waitCooldown()
      await api.openIceRound(code, number, plan.target, plan.positions, plan.moves, plan.tiles, rules.bonus)
    },
    [api, code, waitCooldown],
  )

  const board = view?.board ?? null
  const round = board?.round ?? null
  // 다음에 여는 라운드의 특수 타일 개수·보너스. 진행자가 바꾸기 전까지는 지금 라운드 설정(새로고침해도 이어진다)
  const [rulesDraft, setRulesDraft] = useState<RoundRules | null>(null)
  const rules = rulesDraft ?? rulesOf(round)
  const playing = board?.status === "playing"
  const counting = playing && !!round && (round.phase === "bidding" || round.phase === "demo")
  const seconds = useRemainingSeconds(counting ? round.remaining_ms : null)
  const ready = useRemainingSeconds(playing && round?.phase === "demo" ? round.ready_ms : null)

  // 마감 처리: 입찰·시연 마감마다 tick(전광판·참가자 화면도 같이 보낸다)
  useDeadlineTick(api, code, playing ? round : null, refresh)

  // 게임 중에는 화면이 꺼지지 않게 하고, 탭으로 돌아오면 바로 새로 불러 밀린 마감을 처리한다
  useWakeLock(playing)
  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh()
    document.addEventListener("visibilitychange", onVisible)
    return () => document.removeEventListener("visibilitychange", onVisible)
  }, [refresh])

  const errorCode = partyErrorCode(error)
  if (claimError || isFatalPartyError(errorCode) || errorCode === "invalid_game") {
    return (
      <Message
        text={
          claimError ||
          (errorCode === "not_host"
            ? "진행자 권한이 없습니다. 다른 기기에서 진행자 링크를 열었다면 그 기기에서 진행해 주세요."
            : errorCode === "invalid_game"
              ? "다른 게임의 방이에요. 방을 만든 게임 페이지에서 열어 주세요."
              : describePartyError(error))
        }
      />
    )
  }
  if (!view || !board) return <div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">방 정보를 불러오는 중...</div>

  const joinUrl = origin ? `${origin}${ICE_BASE_PATH}/${code}` : ""
  const lobby = board.status === "lobby"
  const ended = board.status === "ended"
  const engine: Board | null = engineBoard(board)
  const target = round && board.targets ? board.targets[round.target] : null
  const roundNo = round?.number ?? 0
  const canOpen = playing && (!round || round.phase === "result") && roundNo < board.target_count

  const configure = (count: number, mode: PositionMode) => void run(() => api.configureIce(code, count, mode))
  // 시작: 보드를 만들어 보내고 곧바로 1라운드를 연다(1라운드가 실패하면 "1라운드 열기"로 다시)
  const start = () =>
    void run(async () => {
      const generated = generateBoard()
      await api.startIce(code, generated)
      await openRound({ ...board, status: "playing", walls: generated.walls, targets: generated.targets, positions: null, used: [], round: null }, 1, rules)
    })
  const next = () => void run(() => openRound(board, roundNo + 1, rules))
  const skip = () => round && void run(() => api.skipIce(code, round.number))
  const closeBidding = () => round && void run(() => api.closeIceBidding(code, round.number))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">얼음판 대소동 · 진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          <Badge variant={playing ? "default" : "secondary"}>
            {lobby ? "대기 중" : playing ? (round ? `${round.number} / ${board.target_count}라운드` : "시작 중") : "게임 끝"}
          </Badge>
        </div>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="h-4 w-4" />
          {board.participant_count} / {view.room.max_participants}명
        </span>
      </div>

      {playing && <RuleBadges round={round} />}

      {(actionError || (!!error && !isFatalPartyError(errorCode))) && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {actionError || "서버와 연결이 불안정합니다. 잠시 후 자동으로 다시 시도합니다."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
            <span className="text-sm">
              {solving ? (
                <span className="font-semibold">해답 계산 중…</span>
              ) : lobby ? (
                <span className="text-muted-foreground">참가자가 들어오면 시작하세요. 게임 중에도 새 참가자가 들어올 수 있어요.</span>
              ) : ended ? (
                <span className="font-semibold">게임이 끝났어요</span>
              ) : (
                <PhaseLine round={round} seconds={seconds} ready={ready} />
              )}
            </span>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setFocus(true)}>
                <Maximize2 />
                크게 보기
              </Button>
              {lobby && (
                <Button onClick={start} disabled={busy || board.participant_count === 0}>
                  <Play />
                  게임 시작
                </Button>
              )}
              {playing && round?.phase === "bidding" && (
                <Button variant="secondary" onClick={closeBidding} disabled={busy}>
                  <Gavel />
                  입찰 마감
                </Button>
              )}
              {playing && (round?.phase === "thinking" || round?.phase === "bidding") && (
                <Button variant="secondary" onClick={skip} disabled={busy}>
                  <FastForward />
                  넘기기
                </Button>
              )}
              {playing && round?.phase === "demo" && (
                <Button variant="secondary" onClick={skip} disabled={busy}>
                  <SkipForward />
                  건너뛰기
                </Button>
              )}
              {canOpen && (
                <Button onClick={next} disabled={busy}>
                  <Play />
                  {round ? "다음 라운드" : "1라운드 열기"}
                </Button>
              )}
            </div>
          </div>

          {!lobby && engine && board.positions && (
            <Card>
              <CardHeader>
                <CardTitle>{ended ? "최종 보드" : round ? `라운드 ${round.number} / ${board.target_count}` : "보드"}</CardTitle>
                {target && <CardDescription>목표: {targetLabel(target)}</CardDescription>}
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-[minmax(0,1fr)_minmax(0,15rem)]">
                <IceBoardSvg board={engine} positions={board.positions} target={target} moves={round?.demo?.moves} className="mx-auto max-w-[32rem] rounded-md" />
                {round && <RoundDetail round={round} />}
              </CardContent>
            </Card>
          )}

          {!lobby && round && (
            <Card>
              <Collapsible>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>지금 라운드의 최적해</CardTitle>
                    <CollapsibleTrigger asChild>
                      <Button variant="outline" size="sm" className="gap-1">
                        최적해 보기
                        <ChevronDown className="h-4 w-4" />
                      </Button>
                    </CollapsibleTrigger>
                  </div>
                  <CardDescription>진행자도 휴대폰으로 같이 할 수 있어 접어 두었어요. 크게 보기에는 결과 전까지 나오지 않아요</CardDescription>
                </CardHeader>
                <CollapsibleContent>
                  <CardContent>
                    <SolutionPath solution={view.host.solution} exceeded={view.host.solution_exceeded} />
                  </CardContent>
                </CollapsibleContent>
              </Collapsible>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>{ended ? "최종 순위" : lobby ? "참가자" : "참가자 · 순위"}</CardTitle>
              <CardDescription>{lobby ? "게임을 시작하면 목표 0개로 시작해요" : "점수(얻은 목표 + 최단 해 보너스) 순이에요. 중간에 들어온 참가자는 0점으로 시작해요"}</CardDescription>
            </CardHeader>
            <CardContent>
              {board.standings.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">아직 참가자가 없습니다</p>
              ) : (
                <ul className="divide-y">
                  {board.standings.map((s) => (
                    <li key={s.id} className="flex items-center gap-3 py-2">
                      {!lobby && <span className="w-10 shrink-0 text-sm tabular-nums text-muted-foreground">{s.rank}위</span>}
                      <span className="min-w-0 flex-1 truncate font-medium">{s.name}</span>
                      {!lobby && (
                        <>
                          <span className="flex shrink-0 flex-wrap justify-end gap-0.5">
                            {s.targets.map((t) => (board.targets?.[t] ? <TargetIcon key={t} target={board.targets[t]} size={18} /> : null))}
                          </span>
                          {s.bonuses > 0 && (
                            <span className="shrink-0 whitespace-nowrap text-xs font-semibold text-amber-600 dark:text-amber-400">{bonusLabel(s.bonuses)}</span>
                          )}
                          <span className="w-6 shrink-0 text-right font-mono font-semibold tabular-nums">{s.score}</span>
                        </>
                      )}
                      {!ended && <KickButton name={s.name} onClick={() => setKickTarget(s)} />}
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
              {joinUrl && !ended && (
                <div className="flex justify-center">
                  <div className="inline-flex rounded-xl bg-white p-3">
                    <QRCodeSVG value={joinUrl} size={160} marginSize={0} aria-label="참여 QR 코드" />
                  </div>
                </div>
              )}
              {links && origin && (
                <div className="space-y-2">
                  <CopyRow label="참여자" url={joinUrl} icon={<Users className="size-4" />} />
                  <CopyRow label="전광판" url={`${origin}${ICE_BASE_PATH}/${code}/display?key=${links.display_key}`} icon={<Monitor className="size-4" />} />
                  <CopyRow label="진행자" url={`${origin}${ICE_BASE_PATH}/${code}/host?key=${links.host_secret}`} icon={<Lock className="size-4" />} />
                  <p className="text-xs text-muted-foreground">진행자 링크를 연 기기가 진행자가 됩니다. 다른 사람에게 공유하지 마세요.</p>
                </div>
              )}
            </CardContent>
          </Card>

          <RulesCard
            rules={rules}
            disabled={ended}
            note={
              ended
                ? "게임이 끝났어요."
                : lobby || !round
                  ? "게임 시작(1라운드 열기)을 누를 때의 설정이 1라운드에 적용돼요."
                  : "바꾸면 다음 라운드부터 적용돼요. 타일은 라운드마다 새 자리에 놓여요."
            }
            onChange={setRulesDraft}
          />

          <Card>
            <CardHeader>
              <CardTitle>방 설정</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <ListedSwitch listed={view.room.listed} disabled={busy} onChange={(v) => void run(() => api.updateSettings(code, { listed: v }))} />
              <div className="space-y-1.5">
                <Label>목표 수</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(board.target_count)}
                  disabled={busy || !lobby}
                  onValueChange={(v) => v && configure(Number(v), board.mode)}
                >
                  {TARGET_COUNTS.map((n) => (
                    <ToggleGroupItem key={n} value={String(n)} className="px-3">
                      {n}개
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">목표 하나가 한 라운드예요.</p>
              </div>
              <div className="space-y-1.5">
                <Label>동물 위치</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={board.mode}
                  disabled={busy || !lobby}
                  onValueChange={(v) => v && configure(board.target_count, v as PositionMode)}
                >
                  {(["carry", "random"] as const).map((m) => (
                    <ToggleGroupItem key={m} value={m} className="px-3">
                      {MODE_LABELS[m]}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">
                  {board.mode === "carry" ? "앞 라운드가 끝난 위치에서 다음 라운드를 시작해요." : "라운드마다 동물을 무작위로 다시 놓아요."}
                  {lobby ? " 게임을 시작하면 바꿀 수 없어요." : " 게임 중에는 바꿀 수 없어요."}
                </p>
              </div>
              <div className="border-t pt-4">
                <CloseRoomButton code={code} basePath={ICE_BASE_PATH} onClose={() => api.closeRoom(code)} />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {focus && (
        <IceBigBoard
          board={board}
          code={code}
          joinUrl={joinUrl}
          hideSolution={round?.phase !== "result"}
          autoReplay
          corner={
            <Button variant="secondary" size="sm" onClick={() => setFocus(false)}>
              <X />
              닫기
            </Button>
          }
        />
      )}

      <Dialog open={!!kickTarget} onOpenChange={(open) => !open && setKickTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>참가자 내보내기</DialogTitle>
            <DialogDescription>
              {kickTarget?.name} 님을 방에서 내보낼까요? 같은 기기로는 다시 들어올 수 없어요. 입찰은 순서에서 빠지고, 시연 중이면 실패로 처리돼 다음 입찰자가
              시연해요.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setKickTarget(null)}>
              취소
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                const t = kickTarget
                setKickTarget(null)
                if (t) void run(() => api.kick(t.id))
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

const TILE_ROWS: { key: keyof TileCounts; label: string; unit: string; icon: ReactNode }[] = [
  { key: "snow", label: "눈더미", unit: "개", icon: <SnowShape /> },
  { key: "slope", label: "썰매 경사판", unit: "개", icon: <SlopeShape slope={{ color: 2, kind: "/" }} /> },
  { key: "tunnel", label: "얼음굴", unit: "쌍", icon: <TunnelShape pair={0} /> },
]

/** 다음 라운드의 특수 타일 개수(0이면 없음)와 최단 해 보너스 */
function RulesCard({ rules, disabled, note, onChange }: { rules: RoundRules; disabled: boolean; note: string; onChange: (rules: RoundRules) => void }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>라운드 규칙</CardTitle>
        <CardDescription>{note}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {TILE_ROWS.map(({ key, label, unit, icon }) => (
          <div key={key} className="space-y-1.5">
            <Label className="gap-1.5">
              <TileChip size={20}>{icon}</TileChip>
              {label}
            </Label>
            <ToggleGroup
              type="single"
              variant="outline"
              size="sm"
              value={String(rules.counts[key])}
              disabled={disabled}
              onValueChange={(v) => v && onChange({ ...rules, counts: { ...rules.counts, [key]: Number(v) } })}
              aria-label={`${label} 개수`}
            >
              {Array.from({ length: TILE_MAX[key] + 1 }, (_, n) => (
                <ToggleGroupItem key={n} value={String(n)} className="px-3">
                  {n === 0 ? "없음" : `${n}${unit}`}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        ))}
        <p className="text-xs text-muted-foreground">
          눈더미에 들어가면 멈추고, 경사판에서는 판 모양대로 꺾이고(같은 색 동물은 통과), 얼음굴은 같은 번호 굴로 이어져요.
        </p>
        <div className="space-y-1.5 border-t pt-4">
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="ice-bonus">최단 해 보너스</Label>
            <Switch id="ice-bonus" checked={rules.bonus} disabled={disabled} onCheckedChange={(bonus) => onChange({ ...rules, bonus })} />
          </div>
          <p className="text-xs text-muted-foreground">최단 해와 같은 횟수로 성공하면 +1점. {SOLVE_MAX_DEPTH}번 안에 해답이 없는 라운드는 보너스가 없어요.</p>
        </div>
      </CardContent>
    </Card>
  )
}

/** 진행자 화면 폴링 간격: 입찰·시연 중 0.7초, 그 밖의 게임 중 2초, 그 밖 3초 */
function hostPollMs(last: IceHostView | null): number {
  if (last?.board.status !== "playing") return 3000
  const phase = last.board.round?.phase
  return phase === "bidding" || phase === "demo" ? 700 : 2000
}

/** 상단 진행 상황 한 줄 */
function PhaseLine({ round, seconds, ready }: { round: IceRound | null; seconds: number | null; ready: number | null }) {
  if (!round) return <span className="text-muted-foreground">1라운드를 열면 목표가 나와요</span>
  const clock = seconds !== null ? formatClock(seconds) : "-"
  switch (round.phase) {
    case "thinking":
      return (
        <span>
          <span className="font-semibold">생각하는 중</span>
          <span className="ml-3 text-muted-foreground">첫 입찰이 들어오면 60초가 시작돼요. 입찰이 없으면 넘기기</span>
        </span>
      )
    case "bidding":
      return (
        <span>
          <span className="font-semibold">입찰 중</span>
          <span className="ml-3 font-mono tabular-nums">{seconds === 0 ? "마감 중…" : `${clock} 남음`}</span>
        </span>
      )
    case "demo": {
      const demo = round.demo
      if (!demo) return <span className="font-semibold">시연 준비 중</span>
      if (ready !== null && ready > 0) {
        return (
          <span>
            <span className="font-semibold">{demo.name} 님 시연 준비</span>
            <span className="ml-3 font-mono tabular-nums">{ready}</span>
          </span>
        )
      }
      return (
        <span>
          <span className="font-semibold">{demo.name} 님 시연 중</span>
          <span className="ml-3 font-mono tabular-nums">
            이동 {demo.moves.length}
            {demo.bid !== null && ` / ${demo.bid}`}
          </span>
          <span className="ml-3 font-mono tabular-nums">
            {seconds === 0 ? "마감 중…" : `${seconds !== null ? formatClock(Math.min(seconds, DEMO_SECS)) : "-"} 남음`}
          </span>
        </span>
      )
    }
    case "result":
      return <span className="font-semibold">결과</span>
  }
}

/** 보드 옆: 단계별 현황(입찰 순서, 시연, 결과 문구) */
function RoundDetail({ round }: { round: IceRound }) {
  const demo = round.demo
  if (round.phase === "result") {
    const line = resultLine(round)
    const winner = round.outcome === "success" && demo ? demo : null
    return (
      <div className="space-y-3">
        <p className="text-lg font-semibold">{winner ? `${winner.name} 님 성공! ${winner.moves.length}번` : "아무도 목표를 얻지 못했어요"}</p>
        {line && <p className="text-sm text-sky-600 dark:text-sky-300">{line}</p>}
        {round.bids.length > 0 && <BidList bids={round.bids} demoId={null} />}
      </div>
    )
  }
  return (
    <div className="space-y-3">
      {round.phase === "demo" && demo && (
        <p className="text-sm">
          <span className="font-semibold">{demo.name}</span> · 이동 {demo.moves.length}
          {demo.bid !== null && ` / ${demo.bid}`} · <span className="text-muted-foreground">되돌리기 {demo.undos}회</span>
        </p>
      )}
      {round.phase === "thinking" ? (
        <p className="text-sm text-muted-foreground">아직 입찰이 없어요</p>
      ) : (
        <BidList bids={round.bids} demoId={round.phase === "demo" ? (demo?.participant_id ?? null) : null} />
      )}
    </div>
  )
}

/** 입찰 순서(적은 수, 같으면 먼저 부른 순). 실패한 사람은 줄을 긋는다 */
function BidList({ bids, demoId }: { bids: IceBid[]; demoId: string | null }) {
  if (bids.length === 0) return <p className="text-sm text-muted-foreground">입찰이 없었어요</p>
  return (
    <ol className="space-y-1 text-sm" aria-label="입찰 순서">
      {bids.map((b, i) => (
        <li key={b.participant_id} className={cn("flex items-baseline gap-2 rounded-md px-2 py-1", b.participant_id === demoId ? "bg-primary/10" : "bg-muted/50")}>
          <span className="w-4 shrink-0 tabular-nums text-muted-foreground">{i + 1}</span>
          <span className={cn("min-w-0 flex-1 truncate", b.failed && "text-muted-foreground line-through")}>{b.name}</span>
          {b.failed && <span className="shrink-0 text-xs text-destructive">실패</span>}
          {b.participant_id === demoId && <span className="shrink-0 text-xs text-primary">시연 중</span>}
          <span className="w-6 shrink-0 text-right font-mono font-semibold tabular-nums">{b.value}</span>
        </li>
      ))}
    </ol>
  )
}

/** 최적해: 횟수와 경로(동물 + 화살표) */
function SolutionPath({ solution, exceeded }: { solution: [number, number][] | null; exceeded: boolean }) {
  if (!solution) {
    return <p className="text-sm text-muted-foreground">{exceeded ? `${SOLVE_MAX_DEPTH}번 넘게 걸려요(그 안에는 해답이 없어요)` : "아직 해답이 없어요"}</p>
  }
  return (
    <div className="space-y-2">
      <p className="text-lg font-semibold">{solution.length}번</p>
      <ol className="flex flex-wrap gap-1.5">
        {solution.map(([a, d], i) => (
          <li key={i} className="flex items-center gap-1 rounded-md border px-2 py-1 text-sm">
            <span className="text-xs tabular-nums text-muted-foreground">{i + 1}</span>
            <Animal index={a} size={18} />
            {ANIMAL_NAMES[a]}
            <span className="font-semibold">{DIR_ARROWS[d]}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

function KickButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={onClick} aria-label={`${name} 내보내기`}>
      <UserX className="size-4" />
    </Button>
  )
}

/** 얼음판 대소동 진행자 화면 */
export function IceHostPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <IceHostRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
