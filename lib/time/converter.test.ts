import { describe, expect, it } from "vitest"
import { detectTimeFormat } from "./converter"

const iso = (input: string, tz: string) => detectTimeFormat(input, tz).date?.toISOString()

describe("detectTimeFormat", () => {
  it("10자리는 초, 13자리는 밀리초 Unix 타임스탬프", () => {
    expect(detectTimeFormat("1759032639", "UTC")).toMatchObject({ type: "Unix Timestamp (seconds)" })
    expect(iso("1759032639", "UTC")).toBe("2025-09-28T04:10:39.000Z")
    expect(iso("1759032639123", "Asia/Seoul")).toBe("2025-09-28T04:10:39.123Z")
  })

  it("공백 형식은 입력 시간대 기준으로 해석한다", () => {
    expect(iso("2025-09-01 10:00:00", "UTC")).toBe("2025-09-01T10:00:00.000Z")
    expect(iso("2025-09-01 10:00:00", "Asia/Seoul")).toBe("2025-09-01T01:00:00.000Z")
  })

  it("오프셋 없는 T 형식도 공백 형식과 같은 시각이 된다", () => {
    for (const tz of ["UTC", "Asia/Seoul", "America/New_York"]) {
      expect(iso("2025-09-01T10:00:00", tz)).toBe(iso("2025-09-01 10:00:00", tz))
    }
  })

  it("초가 없거나 날짜만 있어도 입력 시간대 기준", () => {
    expect(iso("2025-09-01 10:00", "UTC")).toBe("2025-09-01T10:00:00.000Z")
    expect(iso("2025-09-01", "Asia/Seoul")).toBe("2025-08-31T15:00:00.000Z")
    expect(iso("2025-09-01T10:00:00.250", "UTC")).toBe("2025-09-01T10:00:00.250Z")
  })

  it("일광절약시간 지역도 해당 날짜의 오프셋을 쓴다", () => {
    expect(iso("2025-01-15 10:00:00", "America/New_York")).toBe("2025-01-15T15:00:00.000Z")
    expect(iso("2025-07-15 10:00:00", "America/New_York")).toBe("2025-07-15T14:00:00.000Z")
  })

  it("Z 나 오프셋이 있으면 입력 시간대와 무관한 절대 시각", () => {
    expect(detectTimeFormat("2025-09-01T10:00:00Z", "Asia/Seoul")).toMatchObject({ type: "ISO 8601" })
    expect(iso("2025-09-01T10:00:00Z", "Asia/Seoul")).toBe("2025-09-01T10:00:00.000Z")
    expect(iso("2025-09-01T10:00:00+09:00", "UTC")).toBe("2025-09-01T01:00:00.000Z")
  })

  it("형식 이름에 입력 시간대를 함께 보여준다", () => {
    expect(detectTimeFormat("2025-09-01 10:00:00", "Asia/Seoul", "Seoul (KST)").type).toBe(
      "YYYY-MM-DD HH:mm:ss (Seoul (KST))",
    )
    expect(detectTimeFormat("2025-09-01", "UTC", "UTC").type).toBe("YYYY-MM-DD (UTC)")
  })

  it("존재하지 않는 날짜나 알 수 없는 입력은 실패", () => {
    expect(detectTimeFormat("2025-02-30 10:00:00", "UTC").date).toBeNull()
    expect(detectTimeFormat("2025-13-01", "UTC").date).toBeNull()
    expect(detectTimeFormat("hello", "UTC")).toEqual({ type: "Unknown", date: null })
  })
})
