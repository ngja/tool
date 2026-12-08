import { describe, expect, test } from "vitest"
import { broadcastCooldownLeft, createSingleFlight, formatDelta, isFatalRoomError, normalizeRoomCode, pollInterval, visibleBuzzes } from "./logic"

test("normalizeRoomCode", () => {
  expect(normalizeRoomCode(" abc234 ")).toBe("ABC234")
  expect(normalizeRoomCode("ab c2 34")).toBe("ABC234")
  expect(normalizeRoomCode("https://x.app/collaboration/buzzer/ABC234/host?key=1")).toBe("ABC234")
  expect(normalizeRoomCode("http://localhost:3001/collaboration/buzzer/abc234")).toBe("ABC234")
  expect(normalizeRoomCode("ABC10O")).toBeNull() // 제외 문자
  expect(normalizeRoomCode("ABC23")).toBeNull()
  expect(normalizeRoomCode("")).toBeNull()
})

test("visibleBuzzes: first_only 는 첫 항목만, full_order 는 전부, 빈 배열은 빈 배열", () => {
  const list = [{ rank: 1 }, { rank: 2 }, { rank: 3 }]
  expect(visibleBuzzes(list, "first_only")).toEqual([{ rank: 1 }])
  expect(visibleBuzzes(list, "full_order")).toEqual(list)
  expect(visibleBuzzes([], "first_only")).toEqual([])
})

test('formatDelta: 0→"+0.00s", 123→"+0.12s", 1500→"+1.50s"', () => {
  expect(formatDelta(0)).toBe("+0.00s")
  expect(formatDelta(123)).toBe("+0.12s")
  expect(formatDelta(1500)).toBe("+1.50s")
})

describe("pollInterval", () => {
  const round = (status: "locked" | "open" | "closed", finished_at: string | null = null) => ({ status, finished_at })
  test("open→400, closed&미종료→400, closed&종료→3000, locked→3000", () => {
    expect(pollInterval(round("open"))).toBe(400)
    expect(pollInterval(round("closed"))).toBe(400)
    expect(pollInterval(round("closed", "2026-12-09T00:00:00Z"))).toBe(3000)
    expect(pollInterval(round("locked"))).toBe(3000)
    expect(pollInterval(null)).toBe(3000)
  })
})

test("createSingleFlight: 진행 중 재호출은 undefined 이고 fn 은 1번만 실행, 완료 후에는 다시 실행", async () => {
  let calls = 0
  let release!: () => void
  const fn = createSingleFlight(async (x: number) => {
    calls++
    await new Promise<void>((r) => (release = r))
    return x * 2
  })
  const first = fn(1)
  expect(fn(2)).toBeUndefined()
  expect(fn(3)).toBeUndefined()
  expect(calls).toBe(1)
  release()
  expect(await first).toBe(2)
  const again = fn(4)
  expect(again).toBeInstanceOf(Promise)
  release()
  expect(await again).toBe(8)
  expect(calls).toBe(2)
})

test("createSingleFlight: 실패해도 다음 호출은 다시 실행된다", async () => {
  const fn = createSingleFlight(async () => {
    throw new Error("boom")
  })
  await expect(fn()).rejects.toThrow("boom")
  await expect(fn()).rejects.toThrow("boom")
})

test("isFatalRoomError: 권한·방 없음은 치명적, 네트워크(unknown) 등은 일시적이라 배너로 알린다", () => {
  expect(isFatalRoomError("not_host")).toBe(true)
  expect(isFatalRoomError("room_not_found")).toBe(true)
  expect(isFatalRoomError("invalid_key")).toBe(true)
  expect(isFatalRoomError("unknown")).toBe(false)
  expect(isFatalRoomError(null)).toBe(false)
})

test("broadcastCooldownLeft: 방 전체 신호를 보낸 뒤 1초 동안은 남은 ms, 이후는 0", () => {
  expect(broadcastCooldownLeft(null, 5000)).toBe(0)
  expect(broadcastCooldownLeft(5000, 5000)).toBe(1000)
  expect(broadcastCooldownLeft(5000, 5600)).toBe(400)
  expect(broadcastCooldownLeft(5000, 6000)).toBe(0)
  expect(broadcastCooldownLeft(5000, 9000)).toBe(0)
})
