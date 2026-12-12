"use client"

import { Timer } from "lucide-react"
import { cn } from "@/lib/utils"

type Props = {
  round?: number | null
  /** 난이도 이름(하/중/상 …) */
  difficulty?: string | null
  /** 남은 초. null 이면 타이머를 숨긴다 */
  seconds?: number | null
  /** 정답. 값이 있으면 아래에 크게 띄운다 */
  answer?: number | null
  /** 시간이 다 돼서 공개됐는지 */
  timeUp?: boolean
  /** 정답 공개 전 마감됨(공개 대기) */
  waiting?: boolean
}

/** 문제 판 위에 겹치는 라운드·남은 시간·정답 표시 */
export function StageOverlay({ round, difficulty, seconds, answer, timeUp, waiting }: Props) {
  const urgent = seconds !== null && seconds !== undefined && seconds <= 5
  return (
    <>
      {!!round && (
        <div className="absolute left-4 top-3 z-10 flex items-center gap-2 text-sm text-white/80 sm:text-base">
          <span className="font-semibold text-white">Round {round}</span>
          {difficulty && <span className="rounded-full bg-white/10 px-2 py-0.5 text-xs sm:text-sm">난이도 {difficulty}</span>}
        </div>
      )}
      {seconds !== null && seconds !== undefined && (
        <div
          className={cn(
            "absolute right-4 top-3 z-10 flex items-center gap-1.5 font-mono text-2xl font-bold tabular-nums sm:text-3xl",
            urgent ? "animate-pulse text-rose-400" : "text-white",
          )}
          aria-live="polite"
        >
          <Timer className="size-5 sm:size-6" />
          {seconds}
        </div>
      )}
      {waiting && answer == null && (
        <div className="absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <div className="rounded-2xl bg-black/65 px-5 py-2.5 text-base font-semibold backdrop-blur-sm">마감 · 정답 공개를 기다리는 중</div>
        </div>
      )}
      {answer != null && (
        <div className="absolute inset-x-0 bottom-5 z-10 flex justify-center px-4">
          <div className="flex items-baseline gap-3 rounded-2xl bg-black/65 px-6 py-3 backdrop-blur-sm animate-in fade-in zoom-in-95">
            {timeUp && <span className="text-sm text-white/60">시간 종료 ·</span>}
            <span className="text-base text-white/80 sm:text-lg">정답</span>
            <span className="font-mono text-4xl font-bold tabular-nums text-amber-300 sm:text-5xl">{answer}</span>
            <span className="text-base text-white/80 sm:text-lg">개</span>
          </div>
        </div>
      )}
    </>
  )
}
