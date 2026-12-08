import type { BuzzerErrorCode, DisplayMode, RoundInfo } from "./types"

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/

/** 방 코드 또는 방 링크(URL)를 받아 정규화된 6자리 코드를 돌려준다. 올바르지 않으면 null */
export function normalizeRoomCode(input: string): string | null {
  const fromUrl = input.match(/\/collaboration\/buzzer\/([A-Za-z0-9]{6})(?:[/?#]|$)/)
  const raw = fromUrl ? fromUrl[1] : input
  const code = raw.replace(/\s+/g, "").toUpperCase()
  return CODE_PATTERN.test(code) ? code : null
}

/** 표시 방식에 따라 보여줄 부저 목록 */
export function visibleBuzzes<T>(buzzes: T[], mode: DisplayMode): T[] {
  return mode === "first_only" ? buzzes.slice(0, 1) : buzzes
}

/** 첫 부저와의 시간 차이 표시 */
export function formatDelta(ms: number): string {
  return `+${(ms / 1000).toFixed(2)}s`
}

/** 진행자·전광판 폴링 주기: 접수 중이거나 판정 대기 중이면 빠르게 */
export function pollInterval(round: Pick<RoundInfo, "status" | "finished_at"> | null): number {
  if (!round) return 3000
  if (round.status === "open") return 400
  if (round.status === "closed" && !round.finished_at) return 400
  return 3000
}

/** 진행 중인 호출이 있으면 새 호출을 무시한다(연타·멀티터치 방지) */
export function createSingleFlight<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> | undefined {
  let inFlight = false
  return (...args: A) => {
    if (inFlight) return undefined
    inFlight = true
    return fn(...args).finally(() => {
      inFlight = false
    })
  }
}

const FATAL_CODES: BuzzerErrorCode[] = ["not_host", "room_not_found", "invalid_key", "invalid_secret"]

/** 다시 시도해도 풀리지 않는 오류인지. 나머지(네트워크 등)는 일시적 오류로 보고 배너만 띄운 채 계속 시도한다 */
export function isFatalRoomError(code: BuzzerErrorCode | null): boolean {
  return code !== null && FATAL_CODES.includes(code)
}

/** 방 전체 Broadcast(1+N 메시지)는 1초에 한 번만: 마지막 전송 뒤 남은 대기 시간(ms) */
export function broadcastCooldownLeft(lastAt: number | null, now: number, ms = 1000): number {
  if (lastAt === null) return 0
  return Math.max(0, lastAt + ms - now)
}
