"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { Gamepad2, Lock, Minus, Plus, Trophy } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import { useRoomEvents, useWakeLock } from "@/lib/buzzer/hooks"
import { cooldownLeft, holdingReturn, MARKET_BASE_PATH, MAX_TRADE_QTY, maxBuy } from "@/lib/game/hidden-market-online"
import { describePartyError, isGoneError, partyApi, partyErrorCode } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import type { MarketBoard, MarketMyView, PartyEvent, TradeResult } from "@/lib/game/party/types"
import { NameDialog, PARTY_NAME_KEY } from "../../_party/name-dialog"
import { currentPrices, formatWon, nextRevealRound, PriceCell, RuleList, StandingsList, StatsTable } from "./market-online"

const TRADE_FAIL: Record<Extract<TradeResult, { ok: false }>["reason"], string> = {
  closed: "이번 라운드 거래가 끝났어요",
  too_soon: "잠시 후에 거래할 수 있어요",
  no_cash: "현금이 부족해요",
  no_shares: "가진 주식이 부족해요",
  invalid: "거래할 수 없어요",
}
const SECRET_FAIL: Record<string, string> = {
  used: "이미 시크릿을 썼어요",
  last_round: "마지막 라운드에는 쓸 수 없어요",
  closed: "이번 라운드가 끝나서 쓸 수 없어요",
  invalid: "쓸 수 없어요",
}

function Centered({ children }: { children: React.ReactNode }) {
  return <div className="mx-auto flex min-h-[60vh] max-w-md flex-col items-center justify-center gap-4 p-6 text-center">{children}</div>
}

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/** 숨은 규칙 거래소 참가자 화면(휴대폰): 이름 입력, 대기, 매매·시크릿·규칙·지난 라운드, 최종 결과 */
export function MarketParticipantPage({ code: rawCode }: { code: string }) {
  const code = rawCode.toUpperCase()
  const api = useMemo(() => partyApi("participant"), [])

  const [view, setView] = useState<MarketMyView | null>(null)
  const [fatal, setFatal] = useState("")
  const [notice, setNotice] = useState("")
  const [joinError, setJoinError] = useState("")
  const [joining, setJoining] = useState(false)
  const [savedName] = useState(() => (typeof window === "undefined" ? "" : (localStorage.getItem(PARTY_NAME_KEY) ?? "")))

  // 방이 없거나 닫혔거나 다른 게임의 방이면 다시 시도하지 않는다
  const handleLoadError = useCallback((e: unknown) => {
    if (isGoneError(e) || partyErrorCode(e) === "invalid_game") setFatal(describePartyError(e))
    else setNotice(describePartyError(e))
  }, [])

  const refresh = useCallback(async () => {
    try {
      setView(await api.getMarketMyView(code))
      setNotice("")
    } catch (e) {
      handleLoadError(e)
    }
  }, [api, code, handleLoadError])

  useEffect(() => {
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const load = () => {
      api
        .getMarketMyView(code)
        .then((v) => {
          if (cancelled) return
          setView(v)
          setNotice("")
        })
        .catch((e) => {
          if (cancelled) return
          handleLoadError(e)
          if (!isGoneError(e) && partyErrorCode(e) !== "invalid_game") timer = setTimeout(load, 3000)
        })
    }
    load()
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [api, code, handleLoadError])

  const joined = !!view?.joined && !fatal
  useWakeLock(joined)

  const onEvent = useCallback(
    (event: PartyEvent) => {
      const delay = event.kind === "resync" || event.kind === "stock_round" || event.kind === "stock_started" ? 0 : Math.random() * 400
      setTimeout(() => void refresh(), delay)
    },
    [refresh],
  )
  const { connected } = useRoomEvents<PartyEvent>("participant", code, onEvent, joined, null, "party")

  // 진행 중에는 3초마다(남은 시간·마감 확인), 그 밖에는 실시간이 끊겼을 때만 5초마다
  const playing = view?.board?.status === "playing"
  useEffect(() => {
    if (!joined || (connected && !playing)) return
    const id = setInterval(() => void refresh(), playing ? 3000 : 5000)
    return () => clearInterval(id)
  }, [joined, connected, playing, refresh])

  const handleJoin = async (name: string) => {
    setJoining(true)
    setJoinError("")
    try {
      await api.joinRoom(code, name)
      localStorage.setItem(PARTY_NAME_KEY, name)
      await refresh()
    } catch (e) {
      setJoinError(describePartyError(e))
    } finally {
      setJoining(false)
    }
  }

  const lobbyLink = (
    <Button asChild variant="outline">
      <Link href={MARKET_BASE_PATH}>숨은 규칙 거래소로 가기</Link>
    </Button>
  )

  if (fatal)
    return (
      <Centered>
        <p className="text-lg">{fatal}</p>
        {lobbyLink}
      </Centered>
    )
  if (!view)
    return (
      <Centered>
        <p className="text-muted-foreground">방에 연결하는 중...</p>
        {notice && (
          <p className="text-sm text-destructive" role="alert">
            {notice} 자동으로 다시 시도합니다.
          </p>
        )}
      </Centered>
    )
  if (view.kicked)
    return (
      <Centered>
        <p className="text-lg">진행자가 방에서 내보냈습니다</p>
        {lobbyLink}
      </Centered>
    )

  const board = view.board
  const meRank = view.me?.rank ?? null

  return (
    <div className="mx-auto flex w-full max-w-md flex-col gap-3 p-3 sm:p-6">
      <NameDialog open={!view.joined} gameName="숨은 규칙 거래소" defaultName={savedName} error={joinError} pending={joining} onSubmit={handleJoin} />

      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Gamepad2 className="h-5 w-5 text-primary" />
          <span className="font-semibold">{view.participant?.name ?? "참여자"}</span>
          <Badge variant="outline" className="font-mono">
            {code}
          </Badge>
        </div>
        {meRank !== null && (
          <Badge variant="secondary" className="gap-1">
            <Trophy className="h-3.5 w-3.5" />
            {meRank}위
          </Badge>
        )}
      </div>

      {notice && (
        <p className="text-sm text-destructive" role="alert">
          {notice}
        </p>
      )}

      {board && board.status === "lobby" && <Waiting board={board} />}
      {board && board.status !== "lobby" && !view.me && (
        <Card>
          <CardContent className="pt-6 text-center text-muted-foreground">게임이 이미 시작돼 이번 판에는 참여할 수 없어요.</CardContent>
        </Card>
      )}
      {board && board.status === "playing" && view.me && view.participant && (
        <Trading code={code} api={api} view={view as PlayingView} onChanged={refresh} onView={setView} />
      )}
      {board && board.status === "ended" && view.me && <Finished board={board} meId={view.participant?.id ?? null} me={view.me} />}
    </div>
  )
}

type PlayingView = MarketMyView & { board: MarketBoard; me: NonNullable<MarketMyView["me"]>; participant: NonNullable<MarketMyView["participant"]> }

function Waiting({ board }: { board: MarketBoard }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">진행자가 시작하면 게임이 시작돼요</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          {board.rounds}라운드 · 라운드마다 {board.round_secs >= 60 && `${Math.floor(board.round_secs / 60)}분`}
          {board.round_secs % 60 ? ` ${board.round_secs % 60}초` : ""} · 시작 현금 100,000원
        </p>
        <div className="flex flex-wrap gap-1.5">
          {board.participants.map((p) => (
            <Badge key={p.id} variant="secondary">
              {p.name}
            </Badge>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}

function Trading({
  code,
  api,
  view,
  onChanged,
  onView,
}: {
  code: string
  api: ReturnType<typeof partyApi>
  view: PlayingView
  onChanged: () => Promise<void>
  onView: (update: (v: MarketMyView | null) => MarketMyView | null) => void
}) {
  const { board, me } = view
  const companies = board.companies ?? []
  const prices = currentPrices(board)
  const seconds = useRemainingSeconds(board.closed ? 0 : board.remaining_ms)
  const closed = board.closed || seconds === 0

  const [selected, setSelected] = useState(0)
  const [qtyText, setQtyText] = useState("1")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; tone: "good" | "bad" } | null>(null)
  const [lastOkAt, setLastOkAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [secretOpen, setSecretOpen] = useState(false)
  const [secretStock, setSecretStock] = useState<number | null>(null)

  // 다시 들어왔을 때 서버가 알려 준 남은 대기 시간부터 센다
  const serverCooldown = me.cooldown_ms
  useEffect(() => {
    if (serverCooldown > 0) setLastOkAt((t) => t ?? Date.now() - (2000 - serverCooldown)) // eslint-disable-line react-hooks/set-state-in-effect -- 처음 받은 대기 시간만 반영
  }, [serverCooldown])

  const wait = cooldownLeft(lastOkAt, now)
  useEffect(() => {
    if (wait <= 0) return
    const id = setInterval(() => setNow(Date.now()), 100)
    return () => clearInterval(id)
  }, [wait])

  const qty = Math.max(0, Math.floor(Number(qtyText) || 0))
  const price = prices[selected]
  const holding = me.holdings[selected] ?? 0
  const canMaxBuy = price !== null ? maxBuy(me.cash, price) : null

  const doTrade = async (signed: number) => {
    if (signed === 0 || pending) return
    setPending(true)
    setMessage(null)
    try {
      const res = await api.trade(code, selected, signed)
      if (res.ok) {
        setLastOkAt(Date.now())
        setNow(Date.now())
        onView((v) => (v?.me ? { ...v, me: { ...v.me, cash: res.cash, holdings: res.holdings, cost: res.cost } } : v))
        setMessage({ text: `${companies[selected]} ${Math.abs(signed)}주 ${signed > 0 ? "샀어요" : "팔았어요"}`, tone: "good" })
      } else {
        if (res.reason === "too_soon") setLastOkAt(Date.now() - (2000 - res.cooldown_ms))
        setMessage({ text: TRADE_FAIL[res.reason], tone: "bad" })
      }
    } catch (e) {
      setMessage({ text: describePartyError(e), tone: "bad" })
    } finally {
      setPending(false)
      void onChanged()
    }
  }

  const spendSecretNow = async () => {
    if (secretStock === null) return
    setPending(true)
    try {
      const res = await api.spendSecret(code, secretStock)
      setMessage(res.ok ? { text: `${companies[secretStock]}에 시크릿을 썼어요`, tone: "good" } : { text: SECRET_FAIL[res.reason] ?? "쓸 수 없어요", tone: "bad" })
      setSecretOpen(false)
    } catch (e) {
      setMessage({ text: describePartyError(e), tone: "bad" })
    } finally {
      setPending(false)
      void onChanged()
    }
  }

  const next = nextRevealRound(board)
  const lastRound = board.round >= board.rounds
  const tradeLabel = (text: string) => (wait > 0 ? `${(wait / 1000).toFixed(1)}초` : text)

  return (
    <>
      <Card>
        <CardContent className="space-y-2 pt-4">
          <div className="flex items-center justify-between text-sm">
            <span className="font-semibold">
              {board.round} / {board.rounds}라운드
            </span>
            <span className={cn("font-mono tabular-nums", closed ? "text-muted-foreground" : seconds !== null && seconds <= 10 && "text-destructive")}>
              {closed ? "정산 중…" : seconds !== null ? `${formatClock(seconds)} 남음` : ""}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <div className="rounded-md bg-muted/60 p-2">
              <p className="text-xs text-muted-foreground">현금</p>
              <p className="font-mono font-semibold tabular-nums">{formatWon(me.cash)}</p>
            </div>
            <div className="rounded-md bg-muted/60 p-2">
              <p className="text-xs text-muted-foreground">총자산</p>
              <p className="font-mono font-semibold tabular-nums">{me.assets === null ? "? (시크릿 중)" : formatWon(me.assets)}</p>
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>{next ? `다음 규칙 공개: ${next}라운드` : "모든 규칙이 공개됐어요"}</span>
            {me.secret ? (
              <span>
                시크릿: {companies[me.secret.stock]}({me.secret.round + 1}·{me.secret.round + 2}라운드)
              </span>
            ) : (
              <Button size="sm" variant="outline" className="h-7 gap-1" disabled={closed || lastRound} onClick={() => setSecretOpen(true)}>
                <Lock className="h-3.5 w-3.5" />
                시크릿 쓰기
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      <Tabs defaultValue="stocks">
        <TabsList className="grid w-full grid-cols-3">
          <TabsTrigger value="stocks">종목</TabsTrigger>
          <TabsTrigger value="rules">규칙</TabsTrigger>
          <TabsTrigger value="last">지난 라운드</TabsTrigger>
        </TabsList>

        <TabsContent value="stocks" className="space-y-3">
          <ul className="divide-y rounded-md border">
            {companies.map((name, i) => {
              const held = me.holdings[i] ?? 0
              const p = prices[i]
              const ret = holdingReturn(held, me.cost?.[i] ?? 0, p)
              return (
                <li key={name}>
                  <button
                    type="button"
                    onClick={() => setSelected(i)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 border-l-4 px-3 py-2 text-left",
                      held > 0 ? "border-l-primary bg-primary/5" : "border-l-transparent",
                      selected === i && "bg-primary/15",
                    )}
                  >
                    <span className="min-w-0 space-y-0.5">
                      <span className="block truncate font-medium">{name}</span>
                      {held > 0 && ret ? (
                        <>
                          <span className="flex flex-wrap items-center gap-1.5">
                            <Badge className="px-1.5 py-0 text-sm font-bold tabular-nums">{held.toLocaleString("ko-KR")}주</Badge>
                            <span className="text-xs tabular-nums text-muted-foreground">{ret.value === null ? "평가 비공개" : `≈ ${formatWon(ret.value)}`}</span>
                          </span>
                          {ret.profit !== null && ret.pct !== null && <ProfitLine profit={ret.profit} pct={ret.pct} />}
                        </>
                      ) : (
                        <span className="block text-xs text-muted-foreground">보유 없음</span>
                      )}
                    </span>
                    <PriceCell board={board} stock={i} />
                  </button>
                </li>
              )
            })}
          </ul>

          <Card>
            <CardContent className="space-y-3 pt-4">
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-semibold">{companies[selected]}</span>
                <span className="text-xs text-muted-foreground">
                  {price === null ? "가격 비공개(실제 가격으로 체결돼요)" : `현재가 ${formatWon(price)}`} · 보유 {holding}주
                  {holding > 0 && ` · 평균 매입가 ${formatWon(Math.round((me.cost?.[selected] ?? 0) / holding))}`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button size="icon" variant="outline" aria-label="1주 줄이기" onClick={() => setQtyText(String(Math.max(1, qty - 1)))}>
                  <Minus />
                </Button>
                <Input
                  inputMode="numeric"
                  value={qtyText}
                  onChange={(e) => {
                    const digits = e.target.value.replace(/[^0-9]/g, "").slice(0, 7)
                    setQtyText(digits === "" ? "" : String(Math.min(MAX_TRADE_QTY, Number(digits))))
                  }}
                  className="w-20 text-center font-mono"
                  aria-label="수량"
                />
                <Button size="icon" variant="outline" aria-label="1주 늘리기" onClick={() => setQtyText(String(Math.min(MAX_TRADE_QTY, qty + 1)))}>
                  <Plus />
                </Button>
                <span className="text-sm text-muted-foreground">주</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {canMaxBuy !== null && (
                  <Button size="sm" variant="secondary" onClick={() => setQtyText(String(Math.max(1, canMaxBuy)))}>
                    살 수 있는 만큼({canMaxBuy})
                  </Button>
                )}
                <Button size="sm" variant="secondary" disabled={holding === 0} onClick={() => setQtyText(String(Math.min(MAX_TRADE_QTY, holding)))}>
                  가진 만큼({Math.min(MAX_TRADE_QTY, holding)})
                </Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Button className="bg-red-600 text-white hover:bg-red-700" disabled={closed || pending || wait > 0 || qty < 1} onClick={() => void doTrade(qty)}>
                  {tradeLabel("사기")}
                </Button>
                <Button className="bg-blue-600 text-white hover:bg-blue-700" disabled={closed || pending || wait > 0 || qty < 1} onClick={() => void doTrade(-qty)}>
                  {tradeLabel("팔기")}
                </Button>
              </div>
              {message && (
                <p className={cn("text-sm", message.tone === "good" ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")} role="status">
                  {message.text}
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rules">
          <Card>
            <CardContent className="space-y-2 pt-4">
              <p className="text-xs text-muted-foreground">
                빈칸은 네모 한 칸이 글자 하나예요. 글자 수로 맞혀 보세요.{" "}
                <span className="mx-0.5 inline-block size-[1.05em] rounded-[3px] border border-amber-500 bg-amber-400/30 align-[-0.15em]" aria-hidden />
                주황색 칸은 다음에 공개돼요.
              </p>
              {board.rule_texts && <RuleList companies={companies} texts={board.rule_texts} />}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="last" className="space-y-3">
          <Card>
            <CardContent className="space-y-4 pt-4">
              <StatsTable board={board} />
              <div>
                <p className="mb-1 text-xs text-muted-foreground">순위</p>
                <StandingsList board={board} meId={view.participant.id} />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <Dialog open={secretOpen} onOpenChange={setSecretOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>시크릿 쓰기</DialogTitle>
            <DialogDescription>
              고른 종목은 다음 두 라운드({board.round + 1}·{board.round + 2}라운드) 동안 가격·매매 현황·보유 총량이 공개되지 않아요. 한 게임에 한 번만 쓸 수 있어요.
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-2">
            {companies.map((name, i) => (
              <Button key={name} variant={secretStock === i ? "default" : "outline"} onClick={() => setSecretStock(i)}>
                {name}
              </Button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSecretOpen(false)}>
              취소
            </Button>
            <Button disabled={secretStock === null || pending} onClick={() => void spendSecretNow()}>
              쓰기
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function Finished({ board, meId, me }: { board: MarketBoard; meId: string | null; me: NonNullable<MarketMyView["me"]> }) {
  return (
    <>
      <Card>
        <CardContent className="space-y-1 pt-6 text-center">
          <p className="text-sm text-muted-foreground">게임 끝 · 최종 자산</p>
          <p className="text-3xl font-bold tabular-nums">{me.assets === null ? "-" : formatWon(me.assets)}</p>
          {me.rank !== null && <p className="font-semibold text-amber-600 dark:text-amber-400">{me.rank}위</p>}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">최종 순위</CardTitle>
        </CardHeader>
        <CardContent>
          <StandingsList board={board} meId={meId} />
        </CardContent>
      </Card>
      {board.companies && board.rule_texts && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">규칙 원문</CardTitle>
          </CardHeader>
          <CardContent>
            <RuleList companies={board.companies} texts={board.rule_texts} />
          </CardContent>
        </Card>
      )}
    </>
  )
}

/** 수익 금액과 수익률: 이익은 빨강, 손실은 파랑(증권사 앱과 같은 색) */
function ProfitLine({ profit, pct }: { profit: number; pct: number }) {
  const sign = profit > 0 ? "+" : profit < 0 ? "-" : ""
  return (
    <span
      className={cn(
        "block text-xs font-semibold tabular-nums",
        profit > 0 ? "text-red-600 dark:text-red-400" : profit < 0 ? "text-blue-600 dark:text-blue-400" : "text-muted-foreground",
      )}
    >
      {sign}
      {formatWon(Math.abs(profit))} ({sign}
      {Math.abs(pct)}%)
    </span>
  )
}

