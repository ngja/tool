import { describe, expect, it } from "vitest"
import { formatAgo, lobbyStatus } from "./lobby"
import type { PartyLobbyRoom } from "./types"

const room = (o: Partial<PartyLobbyRoom>): PartyLobbyRoom => ({
  code: "ABCDEF",
  participant_count: 0,
  max_participants: 50,
  round_number: null,
  playing: false,
  created_at: "2026-12-12T00:00:00Z",
  last_active_at: "2026-12-12T00:00:00Z",
  mine: false,
  listed: true,
  ...o,
})

describe("lobbyStatus", () => {
  it("대기 / 진행 중 / 판 끝", () => {
    expect(lobbyStatus(room({}))).toBe("대기 중")
    expect(lobbyStatus(room({ round_number: 2, playing: true }))).toBe("2번째 판 진행 중")
    expect(lobbyStatus(room({ round_number: 3, playing: false }))).toBe("3번째 판 끝")
  })
})

describe("formatAgo", () => {
  it.each([
    [30_000, "방금"],
    [60_000, "1분 전"],
    [59 * 60_000, "59분 전"],
    [60 * 60_000, "1시간 전"],
    [-5_000, "방금"],
  ])("%i ms 전 → %s", (ago, text) => {
    const now = Date.parse("2026-12-12T03:00:00Z")
    expect(formatAgo(new Date(now - ago).toISOString(), now)).toBe(text)
  })
})
