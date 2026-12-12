"use client"

import type { ReactNode } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Lock } from "lucide-react"
import { cn } from "@/lib/utils"
import { changeOf } from "@/lib/game/hidden-market-online"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import type { MarketBoard } from "@/lib/game/party/types"
import { currentPrices, formatWon, nextRevealRound, RuleText, seriesOf, Sparkline } from "./market-online"

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/**
 * 큰 화면(전광판·진행자 크게 보기): 시세판, 라운드·남은 시간, 규칙, 순위, 지난 라운드 매매 현황.
 * 루트가 화면 전체를 덮는다(좁은 화면에서는 세로로 쌓이고 스크롤된다)
 */
export function MarketBigBoard({ board, code, joinUrl, corner }: { board: MarketBoard; code: string; joinUrl: string; corner?: ReactNode }) {
  const seconds = useRemainingSeconds(board.status === "playing" && !board.closed ? board.remaining_ms : null)
  const companies = board.companies ?? []
  const prices = currentPrices(board)
  const lastRound = board.history[board.history.length - 1]?.round ?? board.round
  const next = nextRevealRound(board)
  const stat = board.stats[board.stats.length - 1]

  return (
    <div className="fixed inset-0 z-[60] flex flex-col gap-4 overflow-y-auto bg-[#0b1220] p-4 text-white lg:flex-row lg:overflow-hidden">
      {corner && <div className="absolute right-3 top-3 z-10">{corner}</div>}

      {board.status === "lobby" ? (
        <div className="flex min-h-[70vh] flex-1 flex-col items-center justify-center gap-6 text-center lg:min-h-0">
          <h1 className="text-4xl font-bold">숨은 규칙 거래소</h1>
          {joinUrl && (
            <div className="rounded-2xl bg-white p-4">
              <QRCodeSVG value={joinUrl} size={220} marginSize={0} aria-label="참여 QR 코드" />
            </div>
          )}
          <p className="text-xl text-white/80">
            방 코드 <span className="font-mono text-3xl font-bold text-white">{code}</span>
          </p>
          <div className="flex max-w-3xl flex-wrap justify-center gap-2">
            {board.participants.map((p) => (
              <span key={p.id} className="rounded-full bg-white/10 px-3 py-1 text-lg">
                {p.name}
              </span>
            ))}
          </div>
          <p className="text-white/60">
            {board.rounds}라운드 · 진행자가 시작하면 시작돼요
          </p>
        </div>
      ) : (
        <>
          <div className="flex min-h-[70vh] flex-1 flex-col gap-3 lg:min-h-0">
            <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
              <span className="text-3xl font-bold">{board.final ? "최종 결과" : `${board.round} / ${board.rounds}라운드`}</span>
              {board.status === "playing" && (
                <span className={cn("font-mono text-3xl tabular-nums", seconds !== null && seconds <= 10 ? "text-red-400" : "text-white/80")}>
                  {board.closed || seconds === 0 ? "정산 중…" : seconds !== null ? formatClock(seconds) : ""}
                </span>
              )}
              <span className="text-lg text-white/60">{next ? `다음 규칙 공개: ${next}라운드` : board.final ? "모든 규칙 공개" : "모든 규칙이 공개됐어요"}</span>
            </div>
            <div className="grid flex-1 auto-rows-fr grid-cols-2 gap-3 md:grid-cols-4 lg:grid-cols-4">
              {companies.map((name, i) => {
                const price = prices[i]
                const change = changeOf(board.history, i, lastRound)
                const up = (change?.pct ?? 0) > 0
                const down = (change?.pct ?? 0) < 0
                return (
                  <div key={name} className="flex min-h-28 flex-col justify-between rounded-xl bg-white/5 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xl font-semibold">{name}</span>
                      {board.hidden[i] && <Lock className="h-5 w-5 text-amber-300" aria-label="시크릿" />}
                    </div>
                    {price === null ? (
                      <span className="text-2xl text-white/50">비공개</span>
                    ) : (
                      <div>
                        <span className="font-mono text-3xl font-bold tabular-nums">{price.toLocaleString("ko-KR")}</span>
                        {change && (
                          <span className={cn("ml-2 text-lg tabular-nums", up ? "text-red-400" : down ? "text-sky-400" : "text-white/60")}>
                            {up ? "▲" : down ? "▼" : "−"} {Math.abs(change.pct)}%{change.since > 1 && ` (${change.since}R 전 대비)`}
                          </span>
                        )}
                      </div>
                    )}
                    <Sparkline values={seriesOf(board, i)} className={cn("h-10 w-full", up ? "text-red-400" : down ? "text-sky-400" : "text-white/60")} />
                  </div>
                )
              })}
            </div>
          </div>

          <aside className="flex w-full shrink-0 flex-col gap-4 lg:w-96 lg:overflow-y-auto">
            <section className="rounded-xl bg-white/5 p-3">
              <h2 className="mb-2 text-sm font-semibold text-white/70">{board.final ? "규칙 원문" : "규칙"}</h2>
              <ol className="space-y-1.5 text-sm">
                {companies.map((name, i) => (
                  <li key={name}>
                    <span className="font-semibold">{name}</span> <RuleText segments={board.rule_texts?.[i] ?? []} className="text-white/85" />
                  </li>
                ))}
              </ol>
            </section>
            <section className="rounded-xl bg-white/5 p-3">
              <h2 className="mb-2 text-sm font-semibold text-white/70">{board.final ? "최종 순위" : "순위"}</h2>
              <ol className="space-y-1">
                {board.standings.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 text-lg">
                    <span>
                      <span className="inline-block w-10 tabular-nums text-white/60">{s.rank}위</span>
                      {s.name}
                    </span>
                    <span className="font-mono tabular-nums">{s.assets === null ? "비공개" : formatWon(s.assets)}</span>
                  </li>
                ))}
              </ol>
            </section>
            {stat && (
              <section className="rounded-xl bg-white/5 p-3">
                <h2 className="mb-2 text-sm font-semibold text-white/70">{stat.round}라운드 매매 현황</h2>
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-white/50">
                      <th className="text-left font-normal">종목</th>
                      <th className="text-right font-normal">매수</th>
                      <th className="text-right font-normal">매도</th>
                      <th className="text-right font-normal">보유 총량</th>
                    </tr>
                  </thead>
                  <tbody>
                    {companies.map((name, i) => (
                      <tr key={name}>
                        <td>{name}</td>
                        {[stat.buy[i], stat.sell[i], stat.hold[i]].map((v, k) => (
                          <td key={k} className="text-right font-mono tabular-nums">
                            {v === null ? "?" : v.toLocaleString("ko-KR")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}
          </aside>
        </>
      )}
    </div>
  )
}
