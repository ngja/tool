"use client"

// 얼음판 대소동 큰 화면(전광판·진행자 크게 보기 공용)
import { useState, type ReactNode } from "react"
import { QRCodeSVG } from "qrcode.react"
import { Play, Square } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { DEMO_SECS } from "@/lib/game/ice-slide"
import { bonusLabel, resultLine, shouldAutoReplay, targetLabel } from "@/lib/game/ice-slide-online"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import type { IceBid, IceBoard, IceRound } from "@/lib/game/party/types"
import { Animal, TargetIcon } from "./animals"
import { IceBoardSvg, useEngineBoard } from "./ice-board"
import { RuleBadges, TileLegend } from "./tiles"
import { useSolutionReplay } from "./use-solution-replay"

const formatClock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`

/**
 * 큰 화면: 보드, 현재 목표, 입찰 목록, 타이머(입찰·준비·시연), 시연 현황, 결과와 최단 해 재생, 순위. 시작 전에는 참여 QR.
 * hideSolution 이면 최단 해 경로 재생(자동 재생과 버튼)을 하지 않는다(결과 문구는 보인다).
 * autoReplay 면 라운드가 결과에 들어설 때 알려 줄 게 있으면(아무도 못 얻음, 더 짧은 해가 있었음) 최단 해를 라운드마다 한 번 저절로 재생한다.
 * 재생은 마지막 프레임에서 2초 멈춘 뒤 지금 위치로 돌아간다. 게임이 끝나도 마지막 라운드 결과를 최종 순위 위에 보여 준다.
 * corner 는 오른쪽 위에 얹는 버튼(진행자의 닫기 등)
 */
export function IceBigBoard({
  board,
  code,
  joinUrl,
  hideSolution = false,
  autoReplay = false,
  corner,
}: {
  board: IceBoard
  code: string
  joinUrl: string
  hideSolution?: boolean
  autoReplay?: boolean
  corner?: ReactNode
}) {
  return (
    <div className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-[#0b1220] text-white lg:overflow-hidden">
      {corner && <div className="absolute right-3 top-3 z-10">{corner}</div>}
      {board.status === "lobby" ? <Lobby board={board} code={code} joinUrl={joinUrl} /> : <Game board={board} hideSolution={hideSolution} autoReplay={autoReplay} />}
    </div>
  )
}

function Lobby({ board, code, joinUrl }: { board: IceBoard; code: string; joinUrl: string }) {
  return (
    <div className="flex min-h-full flex-1 flex-col items-center justify-center gap-6 p-6 text-center">
      <div className="flex gap-3" aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <Animal key={i} index={i} size={72} />
        ))}
      </div>
      <h1 className="text-5xl font-bold">얼음판 대소동</h1>
      {joinUrl && (
        <div className="rounded-2xl bg-white p-4">
          <QRCodeSVG value={joinUrl} size={220} marginSize={0} aria-label="참여 QR 코드" />
        </div>
      )}
      <p className="text-xl text-white/80">
        방 코드 <span className="font-mono text-3xl font-bold text-white">{code}</span>
      </p>
      <p className="text-2xl">참가자 {board.participant_count}명</p>
      <p className="text-lg text-white/60">
        목표 {board.target_count}개, {board.mode === "carry" ? "앞 라운드 위치에서 이어가기" : "매 라운드 무작위 배치"}. 진행자가 시작하면 시작돼요
      </p>
    </div>
  )
}

function Game({ board, hideSolution, autoReplay }: { board: IceBoard; hideSolution: boolean; autoReplay: boolean }) {
  const round = board.round
  const engine = useEngineBoard(board)
  const target = round && board.targets ? board.targets[round.target] : null

  const replay = useSolutionReplay(engine, round, !hideSolution)
  // 자동 재생: 결과에 들어선 라운드마다 한 번, 알려 줄 게 있을 때만(렌더 중 파생 상태 갱신)
  const [autoPlayed, setAutoPlayed] = useState<number | null>(null)
  if (autoReplay && replay.canReplay && round && autoPlayed !== round.number) {
    setAutoPlayed(round.number)
    if (shouldAutoReplay(round)) replay.start()
  }
  const ended = board.status === "ended"

  return (
    <div className="flex flex-1 flex-col gap-4 p-4 lg:min-h-0 lg:flex-row lg:p-5">
      <div className="flex justify-center lg:min-h-0 lg:flex-1 lg:items-center">
        {engine && board.positions ? (
          <IceBoardSvg
            board={engine}
            positions={board.positions}
            target={target}
            replay={replay.frames}
            moves={round?.demo?.moves}
            className="w-full max-w-[min(100%,calc(100dvh-2.5rem))] rounded-lg shadow-[0_0_0_6px_rgba(255,255,255,0.06)]"
          />
        ) : (
          <p className="py-20 text-2xl text-white/60">보드를 준비하는 중...</p>
        )}
      </div>

      <aside className="flex flex-col gap-6 lg:min-h-0 lg:w-[26rem] lg:overflow-y-auto 2xl:w-[32rem]">
        <header className="flex items-baseline justify-between gap-3 pr-24">
          <span className="text-3xl font-bold lg:text-4xl">
            {ended ? "최종 결과" : round ? `라운드 ${round.number} / ${board.target_count}` : "곧 시작해요"}
          </span>
        </header>

        {/* 이번 라운드에 켜진 규칙과 타일 범례(게임이 끝나면 숨김) */}
        {round && !ended && <RuleBadges round={round} large className="-mt-2" />}

        {target && board.status === "playing" && (
          <section aria-label="현재 목표" className="flex items-center gap-4">
            <TargetIcon target={target} size={72} />
            <div className="min-w-0">
              <p className="text-2xl font-semibold lg:text-3xl">{targetLabel(target)}</p>
              <div className="mt-1 flex gap-1">
                {(target.color === null ? [0, 1, 2, 3] : [target.color]).map((a) => (
                  <Animal key={a} index={a} size={target.color === null ? 32 : 44} />
                ))}
              </div>
            </div>
          </section>
        )}

        {round && !ended && <TileLegend tiles={round.tiles} iconSize={36} className="text-base lg:text-lg" />}

        {ended && <Winners board={board} />}
        {/* 마지막 라운드는 결과와 게임 끝이 함께 오므로, 끝난 뒤에도 그 결과를 보여 준다 */}
        {ended && round?.phase === "result" && <h2 className="-mb-4 text-lg font-semibold text-white/70">마지막 라운드</h2>}
        {round && (!ended || round.phase === "result") ? (
          <RoundStatus
            round={round}
            replay={
              replay.canReplay ? (
                <Button variant="secondary" size="lg" className="text-lg" onClick={replay.start}>
                  <Play />
                  {replay.on ? "처음부터 다시 재생" : "최단 해 재생"}
                </Button>
              ) : null
            }
            stopReplay={
              replay.on ? (
                <Button variant="ghost" size="lg" className="text-lg text-white/80 hover:bg-white/10 hover:text-white" onClick={replay.stop}>
                  <Square />
                  지금 위치 보기
                </Button>
              ) : null
            }
          />
        ) : (
          !ended && <p className="text-xl text-white/70">진행자가 첫 라운드를 열면 목표가 나와요</p>
        )}

        <Standings board={board} />
      </aside>
    </div>
  )
}

function RoundStatus({ round, replay, stopReplay }: { round: IceRound; replay: ReactNode; stopReplay: ReactNode }) {
  const counting = round.phase === "bidding" || round.phase === "demo"
  const seconds = useRemainingSeconds(counting ? round.remaining_ms : null)
  const ready = useRemainingSeconds(round.phase === "demo" ? round.ready_ms : null)
  const demo = round.demo

  if (round.phase === "thinking") {
    return (
      <section className="space-y-1">
        <p className="text-2xl font-semibold">생각하는 중</p>
        <p className="text-lg text-white/70">휴대폰에서 몇 번 만에 갈 수 있는지 불러 주세요. 첫 입찰이 들어오면 60초가 시작돼요</p>
      </section>
    )
  }

  if (round.phase === "bidding") {
    return (
      <section className="space-y-3">
        <Clock label="입찰 마감까지" seconds={seconds} />
        <BidList bids={round.bids} demoId={null} />
      </section>
    )
  }

  if (round.phase === "demo" && demo) {
    const preparing = ready !== null && ready > 0
    return (
      <section className="space-y-3">
        {preparing ? (
          <div>
            <p className="text-2xl font-semibold lg:text-3xl">{demo.name} 님 시연 준비</p>
            <p className="font-mono text-6xl font-bold tabular-nums text-sky-300">{ready}</p>
          </div>
        ) : (
          <>
            <Clock label="시연 남은 시간" seconds={seconds === null ? null : Math.min(seconds, DEMO_SECS)} />
            <p className="text-2xl lg:text-3xl">
              <span className="font-semibold">{demo.name}</span>
              <span className="text-white/50"> · </span>
              이동 <span className="font-mono font-bold tabular-nums">{demo.moves.length}</span>
              {demo.bid !== null && <span className="font-mono tabular-nums text-white/70"> / {demo.bid}</span>}
              <span className="text-white/50"> · </span>
              <span className="text-lg text-white/60 lg:text-xl">되돌리기 {demo.undos}회</span>
            </p>
          </>
        )}
        <BidList bids={round.bids} demoId={demo.participant_id} />
      </section>
    )
  }

  // 결과
  const line = resultLine(round)
  const winner = round.outcome === "success" && demo ? demo : null
  return (
    <section className="space-y-3">
      <p className="text-3xl font-bold">
        {winner ? `${winner.name} 님 성공! ${winner.moves.length}번` : "아무도 목표를 얻지 못했어요"}
      </p>
      {line && <p className="text-2xl text-sky-300">{line}</p>}
      {(replay || stopReplay) && (
        <div className="flex flex-wrap gap-2">
          {replay}
          {stopReplay}
        </div>
      )}
      {round.bids.length > 0 && <BidList bids={round.bids} demoId={null} />}
    </section>
  )
}

function Clock({ label, seconds }: { label: string; seconds: number | null }) {
  return (
    <div className="flex items-baseline gap-3">
      <span className="text-lg text-white/70">{label}</span>
      <span className={cn("font-mono text-5xl font-bold tabular-nums lg:text-6xl", seconds !== null && seconds <= 10 ? "text-red-400" : "text-white")}>
        {seconds === null ? "-" : formatClock(seconds)}
      </span>
    </div>
  )
}

/** 입찰 목록: 시연 순서대로(적은 수, 같으면 먼저 부른 순). 실패한 사람은 줄을 긋는다 */
function BidList({ bids, demoId }: { bids: IceBid[]; demoId: string | null }) {
  if (bids.length === 0) return <p className="text-lg text-white/60">아직 입찰이 없어요</p>
  return (
    <ol className="space-y-1" aria-label="입찰 순서">
      {bids.map((b, i) => {
        const active = b.participant_id === demoId
        return (
          <li
            key={b.participant_id}
            className={cn("flex items-baseline gap-3 rounded-lg px-3 py-1.5 text-xl lg:text-2xl", active ? "bg-sky-400/20 ring-1 ring-sky-300/60" : "bg-white/5")}
          >
            <span className="w-6 shrink-0 text-base tabular-nums text-white/50">{i + 1}</span>
            <span className={cn("min-w-0 flex-1 truncate", b.failed && "text-white/40 line-through")}>{b.name}</span>
            {b.failed && <span className="shrink-0 text-base text-red-300">실패</span>}
            {active && <span className="shrink-0 text-base text-sky-200">시연 중</span>}
            <span className={cn("w-10 shrink-0 text-right font-mono font-bold tabular-nums", b.failed && "text-white/40")}>{b.value}</span>
          </li>
        )
      })}
    </ol>
  )
}

function Winners({ board }: { board: IceBoard }) {
  const top = board.standings.filter((s) => s.rank === 1 && s.score > 0)
  return (
    <section>
      <p className="text-3xl font-bold">{top.length > 0 ? `${top.map((s) => s.name).join(", ")} 님 우승!` : "게임이 끝났어요"}</p>
    </section>
  )
}

/** 순위: 점수(목표 + 보너스), 얻은 목표 아이콘, 보너스 개수 */
function Standings({ board }: { board: IceBoard }) {
  if (board.standings.length === 0) return null
  return (
    <section aria-label="순위" className="border-t border-white/10 pt-4">
      <h2 className="mb-2 text-lg font-semibold text-white/70">{board.status === "ended" ? "최종 순위" : "순위"}</h2>
      <ol className="space-y-2">
        {board.standings.map((s) => (
          <li key={s.id} className="flex items-center gap-3 text-xl lg:text-2xl">
            <span className="w-12 shrink-0 tabular-nums text-white/60">{s.rank}위</span>
            <span className="min-w-0 flex-1 truncate">{s.name}</span>
            <span className="flex shrink-0 flex-wrap justify-end gap-0.5">
              {s.targets.map((t) => (board.targets?.[t] ? <TargetIcon key={t} target={board.targets[t]} size={24} /> : null))}
            </span>
            {s.bonuses > 0 && <span className="shrink-0 whitespace-nowrap text-base font-semibold text-amber-300">{bonusLabel(s.bonuses)}</span>}
            <span className="w-8 shrink-0 text-right font-mono font-bold tabular-nums">{s.score}</span>
          </li>
        ))}
      </ol>
    </section>
  )
}
