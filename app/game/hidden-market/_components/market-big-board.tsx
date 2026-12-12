"use client"

import { useState, type ReactNode } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Lock } from "lucide-react"
import { cn } from "@/lib/utils"
import { changeOf, priceChart, rankMove, type ChartDot } from "@/lib/game/hidden-market-online"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import type { MarketBoard } from "@/lib/game/party/types"
import { currentPrices, formatWon, nextRevealRound, RuleText } from "./market-online"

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
    <div className="fixed inset-0 z-[60] flex flex-col gap-3 overflow-y-auto bg-[#0b1220] p-4 text-white lg:overflow-hidden lg:p-5">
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
          <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
            <span className="text-3xl font-bold lg:text-4xl">{board.final ? "최종 결과" : `${board.round} / ${board.rounds}라운드`}</span>
            {board.status === "playing" && (
              <span className={cn("font-mono text-3xl tabular-nums lg:text-4xl", seconds !== null && seconds <= 10 ? "text-red-400" : "text-white/80")}>
                {board.closed || seconds === 0 ? "정산 중…" : seconds !== null ? formatClock(seconds) : ""}
              </span>
            )}
            <span className="text-lg text-white/60 lg:text-xl">{next ? `다음 규칙 공개: ${next}라운드` : board.final ? "모든 규칙 공개" : "모든 규칙이 공개됐어요"}</span>
          </div>

          {/* 시세판: 4개씩 두 줄 */}
          <div className="grid auto-rows-fr grid-cols-2 gap-3 md:grid-cols-4 lg:min-h-0 lg:flex-[4]">
            {companies.map((name, i) => {
              const price = prices[i]
              const change = changeOf(board.history, i, lastRound)
              const up = (change?.pct ?? 0) > 0
              const down = (change?.pct ?? 0) < 0
              return (
                <div key={name} className="flex min-h-28 flex-col justify-between gap-1 rounded-xl bg-white/5 p-3 lg:min-h-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate text-xl font-semibold lg:text-2xl">{name}</span>
                    {board.hidden[i] && <Lock className="h-5 w-5 shrink-0 text-amber-300" aria-label="시크릿" />}
                  </div>
                  {price === null ? (
                    <span className="text-2xl text-white/50 lg:text-3xl">비공개</span>
                  ) : (
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="font-mono text-3xl font-bold tabular-nums lg:text-4xl">{price.toLocaleString("ko-KR")}</span>
                      {change && (
                        <span className={cn("text-lg tabular-nums lg:text-xl", up ? "text-red-400" : down ? "text-sky-400" : "text-white/60")}>
                          {up ? "▲" : down ? "▼" : "−"} {Math.abs(change.pct)}%{change.since > 1 && ` (${change.since}R 전 대비)`}
                        </span>
                      )}
                    </div>
                  )}
                  <PriceChart board={board} stock={i} className={cn("min-h-16 flex-1", up ? "text-red-400" : down ? "text-sky-400" : "text-white/60")} />
                </div>
              )
            })}
          </div>

          {/* 아래: 규칙 | 순위 | 지난 라운드 매매 현황 */}
          <div className="grid gap-3 lg:min-h-0 lg:flex-[5] lg:grid-cols-[minmax(0,2.5fr)_minmax(0,1fr)_minmax(0,1.25fr)]">
            <section className="rounded-xl bg-white/5 p-4 lg:overflow-y-auto">
              <h2 className="mb-2 text-lg font-semibold text-white/70 lg:text-xl">{board.final ? "규칙 원문" : "규칙"}</h2>
              <ol className="space-y-5 text-xl lg:text-2xl 2xl:text-3xl">
                {companies.map((name, i) => (
                  <li key={name}>
                    <span className="font-semibold">{name}</span> <RuleText segments={board.rule_texts?.[i] ?? []} className="leading-snug text-white/85" />
                  </li>
                ))}
              </ol>
            </section>
            <section className="rounded-xl bg-white/5 p-4 lg:overflow-y-auto">
              <h2 className="mb-2 text-lg font-semibold text-white/70 lg:text-xl">{board.final ? "최종 순위" : "순위"}</h2>
              <ol className="space-y-1.5">
                {board.standings.map((s) => (
                  <li key={s.id} className="flex items-baseline justify-between gap-3 text-xl lg:text-2xl">
                    <span className="min-w-0 truncate">
                      <span className="mr-1 inline-block min-w-12 tabular-nums text-white/60">{s.rank}위</span>
                      <RankMove prev={s.prev_rank} rank={s.rank} />
                      {s.name}
                    </span>
                    <span className="shrink-0 font-mono tabular-nums">{s.assets === null ? "비공개" : formatWon(s.assets)}</span>
                  </li>
                ))}
              </ol>
            </section>
            <section className="rounded-xl bg-white/5 p-4 lg:overflow-y-auto">
              <h2 className="mb-2 text-lg font-semibold text-white/70 lg:text-xl">{stat ? `${stat.round}라운드 매매 현황` : "매매 현황"}</h2>
              {stat ? (
                <table className="w-full text-base lg:text-lg 2xl:text-xl">
                  <thead>
                    <tr className="text-sm text-white/50 lg:text-base">
                      <th className="pb-1 text-left font-normal">종목</th>
                      <th className="pb-1 text-right font-normal">매수</th>
                      <th className="pb-1 text-right font-normal">매도</th>
                      <th className="pb-1 text-right font-normal">보유 총량</th>
                    </tr>
                  </thead>
                  <tbody>
                    {companies.map((name, i) => (
                      <tr key={name} className="border-t border-white/10">
                        <td className="py-1">{name}</td>
                        {[stat.buy[i], stat.sell[i], stat.hold[i]].map((v, k) => (
                          <td key={k} className="py-1 text-right font-mono tabular-nums">
                            {v === null ? "?" : v.toLocaleString("ko-KR")}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-lg text-white/50">첫 라운드가 끝나면 보여요</p>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

const roundLabel = (d: ChartDot, rounds: number) => (d.round > rounds ? "최종" : `${d.round}라운드`)
/** 점 근처 글자의 가로 정렬: 양 끝에서는 안쪽으로 */
const alignX = (x: number) => (x < 12 ? "translate-x-0" : x > 88 ? "-translate-x-full" : "-translate-x-1/2")

/**
 * 종목 가격 그래프: 가로는 전체 라운드 기준(진행한 만큼만), 라운드마다 점, 전고점·전저점 표시,
 * 마우스를 올리면 그 라운드 가격. 점·글자는 HTML 로 올려 늘어나지 않게 한다
 */
function PriceChart({ board, stock, className }: { board: MarketBoard; stock: number; className?: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const chart = priceChart(
    board.history.map((h) => ({ round: h.round, price: h.prices[stock] })),
    board.rounds,
  )
  const last = chart.dots.length - 1
  const hovered = hover === null ? null : chart.dots[hover]

  return (
    <div className={cn("relative", className)} onMouseLeave={() => setHover(null)}>
      <svg className="absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {chart.runs
          .filter((r) => r.length > 1)
          .map((r, k) => (
            <polyline
              key={k}
              points={r.map((i) => `${chart.dots[i].x},${chart.dots[i].y}`).join(" ")}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          ))}
      </svg>

      {chart.dots.map((d, i) =>
        d.y === null ? null : (
          <span
            key={i}
            className={cn(
              "pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-current",
              i === last ? "size-2.5 lg:size-3" : "size-1.5 lg:size-2",
              hover === i && "ring-2 ring-white",
            )}
            style={{ left: `${d.x}%`, top: `${d.y}%` }}
          />
        ),
      )}

      {chart.high !== null && <Extreme dot={chart.dots[chart.high]} above />}
      {chart.low !== null && <Extreme dot={chart.dots[chart.low]} />}

      {/* 마우스 감지 띠: 라운드마다 한 칸 */}
      {chart.dots.map((d, i) => (
        <span
          key={`hit-${i}`}
          className="absolute inset-y-0 -translate-x-1/2"
          style={{ left: `${d.x}%`, width: `${100 / Math.max(1, board.rounds)}%` }}
          onMouseEnter={() => setHover(i)}
        />
      ))}

      {hovered && (
        <span
          className={cn(
            "pointer-events-none absolute z-10 -translate-y-[calc(100%+8px)] whitespace-nowrap rounded-md bg-white px-2 py-1 text-sm font-medium text-slate-900 shadow-lg",
            alignX(hovered.x),
          )}
          style={{ left: `${hovered.x}%`, top: `${hovered.y ?? 50}%` }}
        >
          {roundLabel(hovered, board.rounds)} · {hovered.price === null ? "비공개" : formatWon(hovered.price)}
        </span>
      )}
    </div>
  )
}

/** 전고점(위)·전저점(아래) 가격 */
function Extreme({ dot, above = false }: { dot: ChartDot; above?: boolean }) {
  return (
    <span
      className={cn(
        "pointer-events-none absolute whitespace-nowrap text-xs font-medium tabular-nums text-white/80 lg:text-sm",
        above ? "-translate-y-[calc(100%+6px)]" : "translate-y-[6px]",
        alignX(dot.x),
      )}
      style={{ left: `${dot.x}%`, top: `${dot.y}%` }}
    >
      {dot.price?.toLocaleString("ko-KR")}
    </span>
  )
}

/** 이전 라운드 대비 순위 변동: ▲n(빨강) / ▼n(파랑) / -(그대로·비교 불가) */
function RankMove({ prev, rank }: { prev: number | null; rank: number }) {
  const m = rankMove(prev, rank)
  return (
    <span
      className={cn(
        "mr-2 inline-block min-w-10 text-base tabular-nums lg:text-lg",
        m.dir === "up" ? "text-red-400" : m.dir === "down" ? "text-sky-400" : "text-white/40",
      )}
      aria-label={m.dir === "up" ? `${m.n}계단 오름` : m.dir === "down" ? `${m.n}계단 내림` : "변동 없음"}
    >
      {m.dir === "up" ? `▲${m.n}` : m.dir === "down" ? `▼${m.n}` : "-"}
    </span>
  )
}

