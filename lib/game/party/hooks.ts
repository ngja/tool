"use client"

import { useEffect, useState } from "react"

/**
 * 서버가 준 남은 시간(ms)을 기기 시계와 무관하게 초 단위로 센다.
 * 제한 시간이 없으면 null. 첫 렌더부터 실제 남은 시간을 돌려줘서, 0 이 되는 순간을 마감으로 믿어도 된다.
 */
export function useRemainingSeconds(remainingMs: number | null | undefined): number | null {
  const toSeconds = (ms: number | null | undefined) => (ms === null || ms === undefined ? null : Math.ceil(ms / 1000))
  const [left, setLeft] = useState(() => toSeconds(remainingMs))
  const [source, setSource] = useState(remainingMs)

  // 새 값이 오면 그 자리에서 맞춘다(렌더 중 파생 상태 갱신)
  if (source !== remainingMs) {
    setSource(remainingMs)
    setLeft(toSeconds(remainingMs))
  }

  useEffect(() => {
    if (remainingMs === null || remainingMs === undefined || remainingMs <= 0) return
    const deadline = performance.now() + remainingMs
    const id = setInterval(() => {
      const next = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
      setLeft(next)
      if (next === 0) clearInterval(id)
    }, 200)
    return () => clearInterval(id)
  }, [remainingMs])

  return left
}
