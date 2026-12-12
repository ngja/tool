import type { PartyErrorCode, PartyRound } from "./types"

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/

/** 방 코드 또는 방 링크(URL, /game/<게임>/<코드>)를 받아 정규화된 6자리 코드를 돌려준다. 올바르지 않으면 null */
export function normalizePartyRoomCode(input: string): string | null {
  const fromUrl = input.match(/\/game\/[a-z-]+\/([A-Za-z0-9]{6})(?:[/?#]|$)/)
  const raw = fromUrl ? fromUrl[1] : input
  const code = raw.replace(/\s+/g, "").toUpperCase()
  return CODE_PATTERN.test(code) ? code : null
}

/** 진행자·전광판 폴링 주기: 답을 받는 중이면 제출 현황이 바로 보이게 빠르게 */
export function partyPollInterval(round: Pick<PartyRound, "revealed"> | null): number {
  if (!round || round.revealed) return 3000
  return 700
}

const FATAL_CODES: PartyErrorCode[] = ["not_host", "room_not_found", "room_closed", "invalid_key", "invalid_secret"]

/** 다시 시도해도 풀리지 않는 오류인지. 나머지(네트워크 등)는 일시적 오류로 보고 계속 시도한다 */
export function isFatalPartyError(code: PartyErrorCode | null): boolean {
  return code !== null && FATAL_CODES.includes(code)
}

/** 진행자·전광판 폴링을 멈출 오류인지(PartyError 의 code 가 치명적일 때). 방이 닫힌 뒤 계속 묻지 않게 */
export function stopWhenGone(error: unknown): boolean {
  const code = error instanceof Error && "code" in error ? (error as { code: unknown }).code : null
  return typeof code === "string" && isFatalPartyError(code as PartyErrorCode)
}

/** 답과 정답의 차이 표시: 정답이면 null */
export function formatDiff(answer: number, total: number): string | null {
  const diff = answer - total
  if (diff === 0) return null
  return diff > 0 ? `+${diff}` : String(diff)
}
