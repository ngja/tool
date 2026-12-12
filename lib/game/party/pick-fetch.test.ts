import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { startPickFetch } from "./pick-fetch"

describe("startPickFetch", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it("고르기 시간(+ 흩어 두는 시간)에 처음 불러오고, 멈출 때까지 다시 불러온다", () => {
    const fetch = vi.fn()
    const stop = startPickFetch(1000, fetch, { delayMs: 200, retryMs: 1500 })
    vi.advanceTimersByTime(1199)
    expect(fetch).toHaveBeenCalledTimes(0)
    vi.advanceTimersByTime(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    // 첫 요청이 실패했거나 아직 못 받았으면 계속 다시 시도한다
    vi.advanceTimersByTime(1500)
    expect(fetch).toHaveBeenCalledTimes(2)
    vi.advanceTimersByTime(3000)
    expect(fetch).toHaveBeenCalledTimes(4)
    stop()
    vi.advanceTimersByTime(10000)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  it("이미 지난 고르기 시간이면 흩어 두는 시간 뒤 바로", () => {
    const fetch = vi.fn()
    const stop = startPickFetch(-5000, fetch, { delayMs: 200, retryMs: 1500 })
    vi.advanceTimersByTime(200)
    expect(fetch).toHaveBeenCalledTimes(1)
    stop()
  })

  it("첫 요청 전에 멈추면 부르지 않는다", () => {
    const fetch = vi.fn()
    const stop = startPickFetch(1000, fetch, { delayMs: 200, retryMs: 1500 })
    stop()
    vi.advanceTimersByTime(10000)
    expect(fetch).not.toHaveBeenCalled()
  })
})
