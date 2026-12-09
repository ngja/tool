"use client"

import type { CSSProperties, RefObject } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { SLOW_MOTION, type Criterion } from "@/lib/marble/engine"
import type { BoardTheme } from "@/lib/marble/themes"
import { VIEW_H, VIEW_W, type RaceResult, type Status } from "./use-marble-race"

type Props = {
  canvasRef: RefObject<HTMLCanvasElement | null>
  status: Status
  countdown: number | null
  closeup: boolean
  criterion: Criterion
  result: RaceResult | null
  /** 참가자가 모자라 출발할 수 없을 때 판 위에 띄울 안내 */
  emptyHint: string | null
  onClose: () => void
  onCopy: () => void
  copied: boolean
  theme: BoardTheme
  className?: string
  style?: CSSProperties
}

export function RaceBoard({ canvasRef, status, countdown, closeup, criterion, result, emptyHint, onClose, onCopy, copied, theme, className, style }: Props) {
  const closeText = status === "decided" ? "통과!" : criterion === "first" ? "결승 직전 — 1등은?" : "결승 직전 — 꼴등은?"
  return (
    <div
      className={cn("w-full max-w-[660px] rounded-[14px] p-2.5 shadow-[inset_0_-3px_0_rgba(0,0,0,.18)] transition-colors", className)}
      style={{ background: theme.frame, ...style }}
    >
      <div className="relative overflow-hidden rounded-md" style={{ aspectRatio: `${VIEW_W} / ${VIEW_H}` }}>
        <canvas ref={canvasRef} className="block h-full w-full" aria-label="구슬 레이스 판" role="img" />

        {/* 결승 직전 클로즈업: 위아래 검은 띠 */}
        <div
          className={cn(
            "absolute inset-x-0 top-0 flex items-center justify-center gap-2.5 overflow-hidden text-[#fafaf9] transition-[height] duration-300",
            closeup ? "h-[34px]" : "h-0",
          )}
          style={{ background: theme.stage }}
        >
          <span className="text-sm font-bold">{closeText}</span>
          <span className="font-mono text-xs text-stone-400">{SLOW_MOTION}배속</span>
        </div>
        <div
          className={cn("absolute inset-x-0 bottom-0 transition-[height] duration-300", closeup ? "h-[34px]" : "h-0")}
          style={{ background: theme.stage }}
        />

        {status === "ready" && emptyHint && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <span className="rounded-md border border-[#1c1917]/15 bg-white px-4 py-2 text-sm font-semibold text-[#1c1917] shadow-sm">{emptyHint}</span>
          </div>
        )}

        {countdown !== null && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span
              key={countdown}
              className={cn(
                "animate-in fade-in zoom-in-150 font-extrabold duration-300",
                countdown === 0 ? "text-7xl sm:text-8xl" : "text-8xl sm:text-9xl",
              )}
              style={{ color: countdown === 0 ? theme.paddle : theme.ink }}
            >
              {countdown === 0 ? "출발" : countdown}
            </span>
          </div>
        )}

        {status === "finished" && result && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#1c1917]/40 p-4">
            <div className="animate-in fade-in slide-in-from-bottom-4 flex w-full max-w-[300px] flex-col items-center gap-2.5 rounded-xl bg-white px-6 pt-7 pb-5 text-center text-[#1c1917] shadow-xl duration-300">
              <div className="relative size-16 rounded-full shadow-[inset_-6px_-8px_0_rgba(0,0,0,.16)]" style={{ background: result.color }}>
                <span className="absolute top-[11px] left-[14px] size-3.5 rounded-full bg-white/80" />
              </div>
              <span className="text-sm font-semibold text-stone-500">{criterion === "first" ? "1등 당첨" : "꼴등 당첨"}</span>
              <span className="text-4xl leading-none font-black tracking-tight sm:text-5xl">{result.name}</span>
              <span className="font-mono text-xs text-stone-500">
                {result.total}명 중 {result.rank}위 · {result.time}
              </span>
              <div className="mt-2 grid w-full grid-cols-2 gap-2">
                <Button variant="outline" className="border-stone-200 bg-white text-[#1c1917] hover:bg-stone-50" onClick={onCopy}>
                  {copied ? "복사했어요" : "결과 복사"}
                </Button>
                <Button className="bg-[#1c1917] text-[#fafaf9] hover:bg-[#1c1917]/90" onClick={onClose}>
                  닫기
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
