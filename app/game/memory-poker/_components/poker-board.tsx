"use client"

import type { ReactNode } from "react"
import { cn } from "@/lib/utils"
import { SHARED_SIZE, type Card } from "@/lib/game/memory-poker"
import { PlayingCard } from "./playing-card"

const COLS = 4
const ROWS = 4

/**
 * 4×4 판. cards 의 null 자리는 뒷면. onPick 이 있으면 자리를 눌러 고른다.
 * picked 자리에는 말(원형 토큰), highlight 자리에는 테두리, marks 는 자리별 작은 배지.
 * 화면 높이에 맞춰 판 전체가 한눈에 들어오도록 폭을 줄인다(reserve = 판 위아래로 남길 높이).
 */
export function PokerBoard({
  cards,
  picked = [],
  onPick,
  highlight = [],
  marks,
  reserve = "16rem",
}: {
  cards: (Card | null)[]
  picked?: number[]
  onPick?: (pos: number) => void
  highlight?: number[]
  marks?: Record<number, ReactNode>
  reserve?: string
}) {
  // 칸 높이 = 폭 × 7/5 (+ 칸 사이)
  const ratio = (COLS * 5) / (ROWS * 7.6)
  return (
    <div
      className="grid w-full gap-2 sm:gap-3"
      style={{ gridTemplateColumns: `repeat(${COLS}, minmax(0, 1fr))`, maxWidth: `min(100%, calc((100dvh - ${reserve}) * ${ratio}))` }}
    >
      {cards.map((card, pos) => {
        const on = picked.includes(pos)
        const order = picked.indexOf(pos)
        const body = (
          <>
            <PlayingCard card={card} faceDown={!card} className={cn(highlight.includes(pos) && "ring-4 ring-amber-400", on && card && "opacity-90")} />
            {on && (
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="flex size-[46%] items-center justify-center rounded-full bg-amber-400 text-sm font-black text-slate-900 shadow-lg ring-4 ring-amber-200/60 sm:text-base">
                  {order + 1}
                </span>
              </span>
            )}
            {marks?.[pos] !== undefined && marks[pos] !== null && <span className="absolute -right-1.5 -top-1.5">{marks[pos]}</span>}
          </>
        )
        return onPick ? (
          <button
            key={pos}
            type="button"
            onClick={() => onPick(pos)}
            className="relative rounded-[8%/6%] outline-none transition hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-amber-300"
            aria-pressed={on}
            aria-label={`${pos + 1}번 자리${on ? " (고름)" : ""}`}
          >
            {body}
          </button>
        ) : (
          <div key={pos} className="relative">
            {body}
          </div>
        )
      })}
    </div>
  )
}

/** 공유 카드 3장(없으면 뒷면) */
export function SharedCards({ cards, className }: { cards: Card[] | null; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      <span className="mr-1 text-sm font-medium text-white/70">공유 카드</span>
      {Array.from({ length: SHARED_SIZE }, (_, i) => (
        <div key={i} className="w-12 sm:w-14">
          <PlayingCard card={cards?.[i] ?? null} faceDown={!cards} />
        </div>
      ))}
    </div>
  )
}
