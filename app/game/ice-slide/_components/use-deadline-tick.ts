"use client"

// 얼음판 대소동 마감 처리: 입찰·시연 마감(시연자가 바뀌면 새 마감)이 지나면 ice_tick 을 보낸다.
// 진행자·전광판·모든 참가자 화면이 같이 써서 진행자 탭이 백그라운드여도 게임이 멈추지 않는다(서버가 이른 호출·중복은 무시)
import { useEffect, useRef } from "react"
import { tickDeadlineKey } from "@/lib/game/ice-slide-online"
import type { PartyApi } from "@/lib/game/party/api"
import { useRemainingSeconds } from "@/lib/game/party/hooks"
import type { IceRound } from "@/lib/game/party/types"

/** 마감이 지났는데 같은 마감이 그대로면(서버가 이르다고 무시, 요청 실패 등) 이 간격으로 다시 보낸다 */
const TICK_RETRY_MS = 3000

/** round 는 게임이 진행 중일 때만 넘긴다(아니면 null). tick 이 성공하면 onTicked 로 새로 불러온다 */
export function useDeadlineTick(api: PartyApi, code: string, round: IceRound | null, onTicked: () => void): void {
  const key = tickDeadlineKey(round)
  const seconds = useRemainingSeconds(key && round ? round.remaining_ms : null)
  const roundNo = round?.number ?? null
  const onTickedRef = useRef(onTicked)
  useEffect(() => {
    onTickedRef.current = onTicked
  })

  // 마감(키)이 바뀌거나 남은 시간이 다시 늘면(더 낮은 입찰로 60초 초기화) 정리된다
  useEffect(() => {
    if (!key || seconds !== 0 || roundNo === null) return
    let cancelled = false
    const fire = () =>
      api.tickIce(code, roundNo).then(
        () => !cancelled && onTickedRef.current(),
        () => {},
      )
    void fire()
    const id = setInterval(() => void fire(), TICK_RETRY_MS)
    return () => {
      cancelled = true
      clearInterval(id)
    }
  }, [api, code, key, seconds, roundNo])
}
