"use client"

import { cn } from "@/lib/utils"
import { cardLabel, type Card } from "@/lib/game/memory-poker"

/** 트럼프 카드 한 장(이미지 없이 그린다). 크기는 감싸는 칸의 폭을 따른다(5:7) */
export function PlayingCard({ card, faceDown, className }: { card: Card | null; faceDown?: boolean; className?: string }) {
  if (faceDown || !card) {
    return (
      <div
        className={cn(
          "aspect-[5/7] w-full rounded-[8%/6%] bg-[repeating-linear-gradient(45deg,#1d4ed8_0_6px,#1e40af_6px_12px)] p-[6%] shadow-md ring-1 ring-white/20",
          className,
        )}
        aria-label="뒤집힌 카드"
      >
        <div className="h-full w-full rounded-[6%/4%] border-2 border-white/40" />
      </div>
    )
  }
  const { rank, suit, red } = cardLabel(card)
  return (
    <div
      className={cn(
        "@container relative aspect-[5/7] w-full select-none rounded-[8%/6%] bg-white shadow-md ring-1 ring-black/10",
        red ? "text-rose-600" : "text-slate-900",
        className,
      )}
      aria-label={`${suitName(suit)} ${rank}`}
    >
      <div className="absolute left-[8%] top-[5%] flex flex-col items-center leading-none">
        <span className="text-[26cqw] font-bold tracking-tighter">{rank}</span>
        <span className="text-[22cqw]">{suit}</span>
      </div>
      <span className="absolute inset-0 flex items-center justify-center pt-[18%] text-[52cqw] leading-none">{suit}</span>
    </div>
  )
}

const suitName = (suit: string) => ({ "♠": "스페이드", "♥": "하트", "♦": "다이아몬드", "♣": "클로버" })[suit] ?? suit
