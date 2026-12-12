import type { PartyLobbyRoom } from "./types"

/** 열린 방 목록의 상태 문구 */
export function lobbyStatus(room: Pick<PartyLobbyRoom, "round_number" | "playing">): string {
  if (room.round_number === null) return "대기 중"
  return room.playing ? `${room.round_number}번째 판 진행 중` : `${room.round_number}번째 판 끝`
}

/** 마지막 활동이 얼마 전인지: 방금 / N분 전 / N시간 전 */
export function formatAgo(iso: string, now: number): string {
  const minutes = Math.floor(Math.max(0, now - Date.parse(iso)) / 60_000)
  if (minutes < 1) return "방금"
  if (minutes < 60) return `${minutes}분 전`
  return `${Math.floor(minutes / 60)}시간 전`
}
