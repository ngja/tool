import { describe, expect, it } from "vitest"
import { isGoneError, PartyError } from "./api"
import { formatDiff, isFatalPartyError, normalizePartyRoomCode, partyPollInterval, stopWhenGone } from "./logic"

describe("normalizePartyRoomCode", () => {
  it("코드나 어느 게임의 방 링크에서든 6자리 코드를 꺼낸다", () => {
    expect(normalizePartyRoomCode(" k7p2qx ")).toBe("K7P2QX")
    expect(normalizePartyRoomCode("https://example.com/game/cube-count/K7P2QX")).toBe("K7P2QX")
    expect(normalizePartyRoomCode("https://example.com/game/rect-count/k7p2qx/host?key=abc")).toBe("K7P2QX")
  })

  it("헷갈리는 글자(0, O, 1, I)나 길이가 틀리면 null", () => {
    expect(normalizePartyRoomCode("K7P2Q0")).toBeNull()
    expect(normalizePartyRoomCode("K7P2QXX")).toBeNull()
    expect(normalizePartyRoomCode("")).toBeNull()
  })
})

describe("partyPollInterval", () => {
  it("답을 받는 중이면 빠르게, 아니면 느리게", () => {
    expect(partyPollInterval({ revealed: false })).toBe(700)
    expect(partyPollInterval({ revealed: true })).toBe(3000)
    expect(partyPollInterval(null)).toBe(3000)
  })
})

describe("isFatalPartyError", () => {
  it("권한·방 없음만 치명적", () => {
    expect(isFatalPartyError("not_host")).toBe(true)
    expect(isFatalPartyError("room_not_found")).toBe(true)
    expect(isFatalPartyError("room_closed")).toBe(true)
    expect(isFatalPartyError("unknown")).toBe(false)
    expect(isFatalPartyError(null)).toBe(false)
  })
})

describe("formatDiff", () => {
  it("정답이면 null, 아니면 부호 붙인 차이", () => {
    expect(formatDiff(23, 23)).toBeNull()
    expect(formatDiff(25, 23)).toBe("+2")
    expect(formatDiff(20, 23)).toBe("-3")
  })
})

describe("isGoneError", () => {
  it("방이 없거나 닫혔을 때만(참가자 화면은 다시 시도하지 않는다)", () => {
    expect(isGoneError(new PartyError("room_not_found"))).toBe(true)
    expect(isGoneError(new PartyError("room_closed"))).toBe(true)
    expect(isGoneError(new PartyError("not_host"))).toBe(false)
    expect(isGoneError(new Error("network"))).toBe(false)
  })
})

describe("stopWhenGone", () => {
  it("치명적 오류(방 닫힘·없음·권한)면 폴링을 멈춘다, 네트워크 오류는 계속", () => {
    expect(stopWhenGone(new PartyError("room_closed"))).toBe(true)
    expect(stopWhenGone(new PartyError("not_host"))).toBe(true)
    expect(stopWhenGone(new PartyError("unknown"))).toBe(false)
    expect(stopWhenGone(new Error("network"))).toBe(false)
    expect(stopWhenGone(null)).toBe(false)
  })
})
