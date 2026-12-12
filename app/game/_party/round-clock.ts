"use client"

import { useEffect, useState } from "react"

/**
 * 서버 시각에 맞춘 라운드 진행. elapsedMs(문제를 낸 뒤 지난 시간, 서버 기준)로 기준 시각을 잡고 0.1초마다 장면을 고른다.
 * 응답 지연만큼 늦게 잡히므로, 같은 라운드에서 여러 번 받으면 가장 이른 기준 시각을 쓴다.
 */
export function useRoundClock(roundId: string | null, elapsedMs: number | null): number | null {
  const [anchor, setAnchor] = useState<{ id: string; at: number } | null>(null)
  const [now, setNow] = useState(0)

  useEffect(() => {
    if (!roundId || elapsedMs === null) return
    const at = Date.now() - elapsedMs
    setAnchor((a) => (a && a.id === roundId && a.at <= at ? a : { id: roundId, at })) // eslint-disable-line react-hooks/set-state-in-effect -- 서버 시각 표본을 받을 때마다 기준 시각을 다듬는다
  }, [roundId, elapsedMs])

  useEffect(() => {
    if (!roundId) return
    const tick = () => setNow(Date.now())
    tick()
    const id = setInterval(tick, 100)
    return () => clearInterval(id)
  }, [roundId])

  if (!anchor || anchor.id !== roundId || now === 0) return null
  return now - anchor.at
}

/** 같은 key 에서 ms 뒤(서버 기준 남은 시간)에 true 가 된다. 이미 지났으면 바로 true */
export function useReached(key: string | null, ms: number | null | undefined): boolean {
  const [reached, setReached] = useState<string | null>(null)
  useEffect(() => {
    if (!key || ms === null || ms === undefined) return
    if (ms <= 0) {
      setReached(key) // eslint-disable-line react-hooks/set-state-in-effect -- 이미 지난 시각이면 바로 표시
      return
    }
    const id = setTimeout(() => setReached(key), ms)
    return () => clearTimeout(id)
  }, [key, ms])
  return !!key && reached === key
}
