"use client"

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { QRCodeSVG } from "qrcode.react"
import { ChevronDown, FastForward, Lock, Maximize2, Monitor, Play, RotateCcw, Users, UserX, X } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Label } from "@/components/ui/label"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { cn } from "@/lib/utils"
import { usePolling, useWakeLock } from "@/lib/buzzer/hooks"
import { broadcastCooldownLeft } from "@/lib/buzzer/logic"
import { generateMarket, ROUND_OPTIONS, ROUND_SECS_OPTIONS } from "@/lib/game/hidden-market"
import { MARKET_BASE_PATH, runSettlement } from "@/lib/game/hidden-market-online"
import { describePartyError, partyApi, partyErrorCode, type PartyHostLinks } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import { isFatalPartyError, stopWhenGone } from "@/lib/game/party/logic"
import type { MarketHostView } from "@/lib/game/party/types"
import { CopyRow } from "../../_party/copy-row"
import { CloseRoomButton, ListedSwitch } from "../../_party/room-admin"
import { MarketBigBoard } from "./market-big-board"
import { formatWon, nextRevealRound, RuleList, Sparkline, StandingsList } from "./market-online"

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
const secsLabel = (s: number) => (s % 60 === 0 ? `${s / 60}분` : `${Math.floor(s / 60)}분 ${s % 60}초`)
const stopOn = (e: unknown) => stopWhenGone(e) || partyErrorCode(e) === "invalid_game"

function Message({ text }: { text: string }) {
  return (
    <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <p className="text-lg">{text}</p>
      <Button asChild variant="outline">
        <Link href={MARKET_BASE_PATH}>숨은 규칙 거래소로 가기</Link>
      </Button>
    </div>
  )
}

function MarketHostRoom({ code }: { code: string }) {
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
  const [kickTarget, setKickTarget] = useState<{ id: string; name: string } | null>(null)

  useEffect(() => {
    if (!secret) return
    let cancelled = false
    api
      .claimHost(code, secret)
      .then(() => {
        if (cancelled) return
        setClaimed(true)
        router.replace(`${MARKET_BASE_PATH}/${code}/host`)
      })
      .catch((e) => !cancelled && setClaimError(describePartyError(e)))
    return () => {
      cancelled = true
    }
  }, [api, code, secret, router])

  // 진행 중에는 실시간 매매 현황 때문에 2초마다(버전 단축 없음)
  const fetcher = useCallback(() => api.getMarketHostView(code), [api, code])
  const { data: view, error, refresh } = usePolling<MarketHostView>(fetcher, (last) => (last?.board.status === "playing" ? 2000 : 3000), claimed, stopOn)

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

  const board = view?.board ?? null
  const rules = view?.host.rules ?? null
  const playing = board?.status === "playing"
  const seconds = useRemainingSeconds(playing && !board.closed ? board.remaining_ms : null)
  const due = playing && (board.closed || seconds === 0)

  // 라운드 정산: 시간이 다 됐거나(화면을 다시 열었을 때 이미 지났어도) "지금 넘기기"를 누르면. 라운드마다 한 번
  const settledRef = useRef<number | null>(null)
  const [settleFailure, setSettleFailure] = useState<{ round: number; message: string } | null>(null)
  const [settling, setSettling] = useState(false)
  const settle = useCallback(
    async (round: number) => {
      if (!rules) return
      settledRef.current = round // 실제로 요청할 때 남긴다
      setSettling(true)
      setSettleFailure(null)
      try {
        await runSettlement(api, code, round, rules)
      } catch (e) {
        // 다른 탭·기기가 이미 정산해 라운드가 넘어갔으면(invalid_settings) 새로 불러오기만 한다
        if (partyErrorCode(e) !== "invalid_settings") {
          setSettleFailure({ round, message: describePartyError(e) })
          // 5초 뒤 다음 새로 고침 때 저절로 다시 시도한다(실패가 남아 있으면 "다시 정산"으로 바로 할 수도 있다)
          setTimeout(() => {
            if (settledRef.current === round) settledRef.current = null
          }, 5000)
        }
      } finally {
        setSettling(false)
        refresh()
      }
    },
    [api, code, rules, refresh],
  )
  const round = board?.round ?? 0
  useEffect(() => {
    if (!due || !rules || settledRef.current === round) return
    void settle(round)
  }, [due, rules, round, settle])
  // 지난 라운드의 실패(응답만 잃고 서버는 정산한 경우 등)는 보이지 않게: 그 버튼이 새 라운드를 바로 끝내지 않도록
  const settleError = settleFailure && settleFailure.round === round ? settleFailure.message : ""

  // 라운드는 이 화면이 넘긴다: 게임 중에는 화면이 꺼지지 않게 하고, 탭으로 돌아오면 바로 새로 불러 밀린 정산을 한다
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

  const joinUrl = origin ? `${origin}${MARKET_BASE_PATH}/${code}` : ""
  const companies = board.companies ?? []
  const truePrices = view.host.prices
  const truthNow = truePrices[truePrices.length - 1]?.prices ?? []
  const next = nextRevealRound(board)
  const lobby = board.status === "lobby"

  const start = () => void run(() => api.startMarket(code, generateMarket(board.participants.length)))
  const configure = (rounds: number, secs: number) => void run(() => api.configureMarket(code, rounds, secs))

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold">숨은 규칙 거래소 · 진행자</h1>
          <Badge variant="outline" className="font-mono text-base">
            {code}
          </Badge>
          <Badge variant={playing ? "default" : "secondary"}>{lobby ? "대기 중" : playing ? `${board.round} / ${board.rounds}라운드` : "게임 끝"}</Badge>
        </div>
        <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
          <Users className="h-4 w-4" />
          {board.participants.length} / {view.room.max_participants}명
        </span>
      </div>

      {(actionError || settleError || (!!error && !isFatalPartyError(errorCode))) && (
        <p className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-destructive" role="alert">
          {settleError ? `정산하지 못했어요: ${settleError}` : actionError || "서버와 연결이 불안정합니다. 잠시 후 자동으로 다시 시도합니다."}
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border px-4 py-3">
            {lobby && (
              <span className="text-sm text-muted-foreground">
                참가자가 모두 들어오면 시작하세요. 시작하면 규칙이 무작위로 정해지고 새 참가자는 받지 않아요.
              </span>
            )}
            {playing && (
              <span className="text-sm">
                <span className="font-semibold">
                  {board.round} / {board.rounds}라운드
                </span>
                <span className="ml-3 font-mono tabular-nums">{due || settling ? "정산 중…" : seconds !== null ? `${formatClock(seconds)} 남음` : ""}</span>
                <span className="ml-3 text-muted-foreground">{next ? `다음 규칙 공개 ${next}라운드` : "모든 규칙 공개됨"}</span>
                <span className="mt-1 block text-xs text-muted-foreground">라운드는 이 화면이 넘겨요. 게임이 끝날 때까지 이 화면을 켜 두세요.</span>
              </span>
            )}
            {board.status === "ended" && <span className="text-sm font-semibold">게임이 끝났어요</span>}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => setFocus(true)}>
                <Maximize2 />
                크게 보기
              </Button>
              {lobby && (
                <Button onClick={start} disabled={busy || board.participants.length === 0}>
                  <Play />
                  게임 시작
                </Button>
              )}
              {playing && settleError && (
                <Button variant="secondary" onClick={() => void settle(board.round)} disabled={settling}>
                  <RotateCcw />
                  다시 정산
                </Button>
              )}
              {playing && !settleError && (
                <Button variant="secondary" onClick={() => void settle(board.round)} disabled={settling || busy || due}>
                  <FastForward />
                  지금 넘기기
                </Button>
              )}
            </div>
          </div>

          {!lobby && (
            <Card>
              <CardHeader>
                <CardTitle>시세</CardTitle>
                <CardDescription>실제 가격이에요. 자물쇠는 참가자에게 가려진 종목이에요.</CardDescription>
              </CardHeader>
              <CardContent>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th className="text-left font-normal">종목</th>
                      <th className="text-right font-normal">가격</th>
                      <th className="text-right font-normal">이번 라운드 매수</th>
                      <th className="text-right font-normal">매도</th>
                      <th className="w-24 font-normal" />
                    </tr>
                  </thead>
                  <tbody>
                    {companies.map((name, i) => (
                      <tr key={name} className="border-t">
                        <td className="py-1.5">
                          <span className="inline-flex items-center gap-1">
                            {name}
                            {board.hidden[i] && <Lock className="h-3.5 w-3.5 text-amber-500" aria-label="시크릿" />}
                          </span>
                        </td>
                        <td className="text-right font-mono tabular-nums">{truthNow[i]?.toLocaleString("ko-KR")}</td>
                        <td className="text-right font-mono tabular-nums">{view.host.live?.buy[i] ?? "-"}</td>
                        <td className="text-right font-mono tabular-nums">{view.host.live?.sell[i] ?? "-"}</td>
                        <td className="pl-2">
                          <Sparkline values={truePrices.map((h) => h.prices[i])} className="h-6 w-24 text-primary" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>참가자</CardTitle>
              <CardDescription>{lobby ? "게임을 시작하면 각자 현금 100,000원으로 시작해요" : "현금·자산은 진행자에게만 보이는 실제 값이에요"}</CardDescription>
            </CardHeader>
            <CardContent>
              {lobby ? (
                board.participants.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">아직 참가자가 없습니다</p>
                ) : (
                  <ul className="divide-y">
                    {board.participants.map((p) => (
                      <li key={p.id} className="flex items-center gap-3 py-2">
                        <span className="min-w-0 flex-1 truncate font-medium">{p.name}</span>
                        <KickButton name={p.name} onClick={() => setKickTarget(p)} />
                      </li>
                    ))}
                  </ul>
                )
              ) : (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted-foreground">
                      <th className="text-left font-normal">이름</th>
                      <th className="text-right font-normal">현금</th>
                      <th className="text-right font-normal">자산</th>
                      <th className="text-right font-normal">시크릿</th>
                      <th className="w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {view.host.accounts.map((a) => (
                      <tr key={a.id} className={cn("border-t", a.kicked && "text-muted-foreground line-through")}>
                        <td className="py-1.5">{a.name}</td>
                        <td className="text-right font-mono tabular-nums">{formatWon(a.cash)}</td>
                        <td className="text-right font-mono tabular-nums">{formatWon(a.assets)}</td>
                        <td className="text-right text-xs">{a.secret ? `${companies[a.secret.stock]} (${a.secret.round}R)` : "-"}</td>
                        <td className="text-right">{!a.kicked && <KickButton name={a.name} onClick={() => setKickTarget(a)} />}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </CardContent>
          </Card>

          {!lobby && view.host.rule_texts_all && (
            <Card>
              <Collapsible>
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle>규칙 원문</CardTitle>
                    <CollapsibleTrigger asChild>
                      <Button variant="outline" size="sm" className="gap-1">
                        규칙 보기
                        <ChevronDown className="h-4 w-4" />
                      </Button>
                    </CollapsibleTrigger>
                  </div>
                  <CardDescription>진행자 화면이 큰 화면에 비칠 수 있어 접어 두었어요</CardDescription>
                </CardHeader>
                <CollapsibleContent>
                  <CardContent>
                    <RuleList companies={companies} texts={view.host.rule_texts_all[4]} />
                  </CardContent>
                </CollapsibleContent>
              </Collapsible>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>참여 링크</CardTitle>
              <CardDescription>QR을 찍거나 방 코드 {code} 를 입력해 들어와요</CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {joinUrl && lobby && (
                <div className="flex justify-center">
                  <div className="inline-flex rounded-xl bg-white p-3">
                    <QRCodeSVG value={joinUrl} size={160} marginSize={0} aria-label="참여 QR 코드" />
                  </div>
                </div>
              )}
              {links && origin && (
                <div className="space-y-2">
                  <CopyRow label="참여자" url={joinUrl} icon={<Users className="size-4" />} />
                  <CopyRow label="전광판" url={`${origin}${MARKET_BASE_PATH}/${code}/display?key=${links.display_key}`} icon={<Monitor className="size-4" />} />
                  <CopyRow label="진행자" url={`${origin}${MARKET_BASE_PATH}/${code}/host?key=${links.host_secret}`} icon={<Lock className="size-4" />} />
                  <p className="text-xs text-muted-foreground">진행자 링크를 연 기기가 진행자가 됩니다. 다른 사람에게 공유하지 마세요.</p>
                </div>
              )}
            </CardContent>
          </Card>

          {!lobby && (
            <Card>
              <CardHeader>
                <CardTitle>{board.final ? "최종 순위" : "순위"}</CardTitle>
                <CardDescription>참가자에게 공개된 순위예요(라운드 시작 때 갱신)</CardDescription>
              </CardHeader>
              <CardContent>
                <StandingsList board={board} />
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle>방 설정</CardTitle>
            </CardHeader>
            <CardContent className="space-y-5">
              <ListedSwitch listed={view.room.listed} disabled={busy} onChange={(v) => void run(() => api.updateSettings(code, { listed: v }))} />
              <div className="space-y-1.5">
                <Label>라운드 수</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(board.rounds)}
                  disabled={busy || !lobby}
                  onValueChange={(v) => v && configure(Number(v), board.round_secs)}
                >
                  {ROUND_OPTIONS.map((n) => (
                    <ToggleGroupItem key={n} value={String(n)} className="px-3">
                      {n}라운드
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
              <div className="space-y-1.5">
                <Label>라운드 시간</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  size="sm"
                  value={String(board.round_secs)}
                  disabled={busy || !lobby}
                  onValueChange={(v) => v && configure(board.rounds, Number(v))}
                >
                  {ROUND_SECS_OPTIONS.map((s) => (
                    <ToggleGroupItem key={s} value={String(s)} className="px-2.5">
                      {secsLabel(s)}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p className="text-xs text-muted-foreground">
                  {lobby
                    ? `약 ${Math.round((board.rounds * board.round_secs) / 60)}분 걸려요. 게임을 시작하면 바꿀 수 없어요.`
                    : "게임 중에는 바꿀 수 없어요."}
                </p>
              </div>
              <div className="border-t pt-4">
                <CloseRoomButton code={code} basePath={MARKET_BASE_PATH} onClose={() => api.closeRoom(code)} />
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {focus && (
        <MarketBigBoard
          board={board}
          code={code}
          joinUrl={joinUrl}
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
              {kickTarget?.name} 님을 방에서 내보낼까요? 같은 기기로는 다시 들어올 수 없어요. 게임 중이면 순위에서 빠지고, 가진 주식은 보유 총량에 그대로 남아요.
            </DialogDescription>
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

function KickButton({ name, onClick }: { name: string; onClick: () => void }) {
  return (
    <Button variant="ghost" size="icon" className="size-8 text-muted-foreground" onClick={onClick} aria-label={`${name} 내보내기`}>
      <UserX className="size-4" />
    </Button>
  )
}

/** 숨은 규칙 거래소 진행자 화면 */
export function MarketHostPage({ code }: { code: string }) {
  return (
    <Suspense fallback={<div className="flex min-h-[60vh] items-center justify-center text-muted-foreground">불러오는 중...</div>}>
      <MarketHostRoom code={code.toUpperCase()} />
    </Suspense>
  )
}
