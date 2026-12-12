"use client"

import type { RealtimeChannel } from "@supabase/supabase-js"
import { useCallback, useEffect, useRef, useState } from "react"
import { ensureSession, getSupabase, type BuzzerRole } from "@/lib/supabase/client"
import type { RoomEvent } from "./types"

/**
 * room:{CODE} 비공개 채널 구독. personalId 를 주면 개인 토픽 room:{CODE}:{personalId} 도 함께 받는다
 * (패널티 해제·점수 조정처럼 한 사람에게만 필요한 신호).
 * 구독 성공, 화면 복귀(visibilitychange), 네트워크 복구(online) 때마다 { kind: "resync" } 를 보낸다.
 * 화면 복귀 때는 소켓이 겉으로 joined 여도 반쯤 끊겨 있을 수 있어(휴대폰 절전, NAT 만료) 항상 새로 연결한다.
 * 참여자는 join_room 이후에만 구독 권한이 생기므로 enabled 로 시점을 늦춘다.
 * topicPrefix 로 다른 게임의 채널(예: 큐브 세기 cube:{CODE})도 같은 방식으로 받는다.
 */
export function useRoomEvents<E extends { kind: string } = RoomEvent>(
  role: BuzzerRole,
  code: string | null,
  onEvent: (event: E) => void,
  enabled = true,
  personalId: string | null = null,
  topicPrefix = "room",
): { connected: boolean } {
  const [connected, setConnected] = useState(false)
  const onEventRef = useRef(onEvent)
  useEffect(() => {
    onEventRef.current = onEvent
  })

  useEffect(() => {
    if (!code || !enabled) return
    const client = getSupabase(role)
    const base = `${topicPrefix}:${code}`
    const topics = personalId ? [base, `${base}:${personalId}`] : [base]
    let channels: RealtimeChannel[] = []
    let generation = 0
    let cancelled = false
    let retryTimer: ReturnType<typeof setTimeout> | undefined

    const subscribe = async (forceReconnect = false) => {
      clearTimeout(retryTimer)
      const mine = ++generation
      const old = channels
      channels = []
      for (const ch of old) await client.removeChannel(ch)
      if (forceReconnect) await client.realtime.disconnect()
      await ensureSession(client)
      await client.realtime.setAuth()
      if (cancelled || mine !== generation) return
      const joined = new Set<string>()
      setConnected(false)
      channels = topics.map((topic) => {
        const ch = client.channel(topic, { config: { private: true } })
        ch.on("broadcast", { event: "room_event" }, ({ payload }) => onEventRef.current(payload as E))
        ch.subscribe((status) => {
          if (cancelled || mine !== generation) return
          if (status === "SUBSCRIBED") {
            joined.add(topic)
            if (joined.size === topics.length) {
              setConnected(true)
              onEventRef.current({ kind: "resync" } as E)
            }
          } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
            joined.delete(topic)
            setConnected(false)
            if (status !== "CLOSED") retryTimer = setTimeout(() => void subscribe(), 2000)
          }
        })
        return ch
      })
    }

    const onVisible = () => {
      if (document.visibilityState !== "visible") return
      onEventRef.current({ kind: "resync" } as E)
      void subscribe(true)
    }
    const onOnline = () => void subscribe(true)

    void subscribe()
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("online", onOnline)
    return () => {
      cancelled = true
      clearTimeout(retryTimer)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("online", onOnline)
      for (const ch of channels) void client.removeChannel(ch)
      setConnected(false)
    }
  }, [role, code, enabled, personalId, topicPrefix])

  return { connected }
}

type Versioned = { changed: true; version: number }
type Unchanged = { changed: false; version: number }

/**
 * 버전 기반 폴링. 응답이 changed:false 면 직전 값을 유지한다.
 * refresh() 는 즉시 한 번 다시 읽는다(진행자 조작 직후 등).
 */
export function usePolling<T extends Versioned>(
  fetcher: (knownVersion?: number) => Promise<T | Unchanged>,
  intervalFor: (last: T | null) => number,
  enabled = true,
): { data: T | null; error: unknown; refresh: () => void } {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const fetcherRef = useRef(fetcher)
  const intervalRef = useRef(intervalFor)
  const lastRef = useRef<T | null>(null)
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const runRef = useRef<() => Promise<void>>(async () => {})
  useEffect(() => {
    fetcherRef.current = fetcher
    intervalRef.current = intervalFor
  })

  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    const run = async () => {
      clearTimeout(timerRef.current)
      try {
        const res = await fetcherRef.current(lastRef.current?.version)
        if (cancelled) return
        if (res.changed) {
          lastRef.current = res
          setData(res)
        }
        setError(null)
      } catch (e) {
        if (!cancelled) setError(e)
      }
      if (!cancelled) timerRef.current = setTimeout(() => void run(), intervalRef.current(lastRef.current))
    }
    runRef.current = run
    void run()
    return () => {
      cancelled = true
      clearTimeout(timerRef.current)
    }
  }, [enabled])

  const refresh = useCallback(() => void runRef.current(), [])
  return { data, error, refresh }
}

/** 서버가 준 남은 시간(ms)을 기기 시계와 무관하게 초 단위로 센다 */
export function useCountdown(remainingMs: number | null): number {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!remainingMs || remainingMs <= 0) return
    const deadline = performance.now() + remainingMs
    const tick = () => {
      const left = Math.max(0, Math.ceil((deadline - performance.now()) / 1000))
      setSeconds(left)
      return left
    }
    tick()
    const id = setInterval(() => {
      if (tick() === 0) clearInterval(id)
    }, 200)
    return () => clearInterval(id)
  }, [remainingMs])
  return remainingMs && remainingMs > 0 ? seconds : 0
}

/** 화면 꺼짐 방지(지원하는 브라우저에서만) */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || typeof navigator === "undefined" || !("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    let stopped = false
    const request = async () => {
      try {
        lock = await navigator.wakeLock.request("screen")
      } catch {
        // 배터리 절약 모드 등으로 거부될 수 있다. 화면 꺼짐 방지는 부가 기능이라 무시한다.
      }
    }
    const onVisible = () => {
      if (!stopped && document.visibilityState === "visible") void request()
    }
    void request()
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      stopped = true
      document.removeEventListener("visibilitychange", onVisible)
      void lock?.release()
    }
  }, [active])
}
