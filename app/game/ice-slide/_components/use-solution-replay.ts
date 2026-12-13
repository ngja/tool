"use client"

// 얼음판 대소동 결과 화면의 최단 해 재생(큰 화면·휴대폰 공용)
import { useEffect, useState } from "react"
import type { Board } from "@/lib/game/ice-slide"
import { replayFrames, solutionMoves, type MotionFrame } from "@/lib/game/ice-slide-online"
import type { IceRound } from "@/lib/game/party/types"
import { replayDurationMs } from "./ice-board"

export type SolutionReplay = ReturnType<typeof useSolutionReplay>

/** 재생이 끝난 뒤 마지막 프레임을 보여 주는 시간(ms). 그 뒤 지금 위치로 돌아간다 */
const REPLAY_HOLD_MS = 2000

/**
 * 프레임은 경사판·굴을 지나는 칸까지 펼친 MotionFrame 들.
 * start() 를 누를 때마다 새 프레임 배열이라 처음부터 다시 재생되고, 라운드가 바뀌면 저절로 꺼진다.
 * 끝나면 마지막 프레임에서 잠깐 멈춘 뒤 지금 위치로 돌아간다. enabled 가 false 면 재생할 수 없다
 */
export function useSolutionReplay(engine: Board | null, round: IceRound | null, enabled = true) {
  const [state, setState] = useState<{ round: number; frames: MotionFrame[]; ms: number } | null>(null)
  const on = !!round && round.phase === "result" && state?.round === round.number
  const canReplay = enabled && !!engine && !!round && round.phase === "result" && (round.solution?.length ?? 0) > 0

  useEffect(() => {
    if (!state) return
    const id = setTimeout(() => setState(null), state.ms + REPLAY_HOLD_MS)
    return () => clearTimeout(id)
  }, [state])

  const start = () => {
    if (!engine || !round) return
    const frames = replayFrames(engine, round.start_positions, solutionMoves(round.solution))
    setState({ round: round.number, frames, ms: replayDurationMs(engine, frames) })
  }

  return { frames: on && state ? state.frames : null, on, canReplay, start, stop: () => setState(null) }
}
