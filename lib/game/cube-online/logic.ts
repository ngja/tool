import { cropHeights, type CubePile } from "@/lib/game/cube-count"
import type { CubeErrorCode, CubeRound } from "./types"

const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{6}$/

/** 방 코드 또는 방 링크(URL)를 받아 정규화된 6자리 코드를 돌려준다. 올바르지 않으면 null */
export function normalizeCubeRoomCode(input: string): string | null {
  const fromUrl = input.match(/\/game\/cube-count\/([A-Za-z0-9]{6})(?:[/?#]|$)/)
  const raw = fromUrl ? fromUrl[1] : input
  const code = raw.replace(/\s+/g, "").toUpperCase()
  return CODE_PATTERN.test(code) ? code : null
}

/** 서버가 준 heights 를 그리기용 더미로. 없으면 null */
export function pileFromHeights(heights: number[][] | null | undefined): CubePile | null {
  if (!heights?.length) return null
  const pile = cropHeights(heights)
  return pile.total > 0 ? pile : null
}

/** 진행자·전광판 폴링 주기: 답을 받는 중이면 제출 현황이 바로 보이게 빠르게 */
export function cubePollInterval(round: Pick<CubeRound, "revealed"> | null): number {
  if (!round || round.revealed) return 3000
  return 700
}

const FATAL_CODES: CubeErrorCode[] = ["not_host", "room_not_found", "invalid_key", "invalid_secret"]

/** 다시 시도해도 풀리지 않는 오류인지. 나머지(네트워크 등)는 일시적 오류로 보고 계속 시도한다 */
export function isFatalCubeError(code: CubeErrorCode | null): boolean {
  return code !== null && FATAL_CODES.includes(code)
}

/** 답과 정답의 차이 표시: 정답이면 null */
export function formatDiff(answer: number, total: number): string | null {
  const diff = answer - total
  if (diff === 0) return null
  return diff > 0 ? `+${diff}` : String(diff)
}
