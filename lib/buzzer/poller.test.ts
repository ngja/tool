import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPoller } from "./poller"

type V = { changed: true; version: number; n: number }

describe("createPoller", () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const flush = async () => {
    await vi.advanceTimersByTimeAsync(0)
  }

  it("간격마다 다시 읽고, 바뀐 값만 넘기며, 알고 있는 버전을 보낸다", async () => {
    let n = 0
    const fetch = vi.fn(async (known?: number) => (known === 2 ? { changed: false as const, version: 2 } : ({ changed: true, version: ++n, n } as V)))
    const onData = vi.fn()
    const p = createPoller<V>({ fetch, intervalFor: () => 1000, onData, onError: () => {} })
    p.start()
    await flush()
    expect(onData).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1000)
    expect(onData).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).toHaveBeenLastCalledWith(2)
    expect(onData).toHaveBeenCalledTimes(2) // changed:false 는 넘기지 않는다
    p.stop()
  })

  it("일시적 오류는 계속 다시 시도한다", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("network")
    })
    const onError = vi.fn()
    const p = createPoller<V>({ fetch, intervalFor: () => 700, onData: () => {}, onError })
    p.start()
    await flush()
    await vi.advanceTimersByTimeAsync(2100)
    expect(fetch).toHaveBeenCalledTimes(4)
    expect(onError).toHaveBeenLastCalledWith(expect.any(Error))
    p.stop()
  })

  it("stopOn 에 걸리는 오류(방이 닫힘 등)면 더 부르지 않는다", async () => {
    const fetch = vi.fn(async () => {
      throw new Error("room_closed")
    })
    const p = createPoller<V>({ fetch, intervalFor: () => 700, onData: () => {}, onError: () => {}, stopOn: (e) => (e as Error).message === "room_closed" })
    p.start()
    await flush()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it("stop 뒤에는 부르지 않는다", async () => {
    const fetch = vi.fn(async () => ({ changed: true, version: 1, n: 1 }) as V)
    const p = createPoller<V>({ fetch, intervalFor: () => 700, onData: () => {}, onError: () => {} })
    p.start()
    await flush()
    p.stop()
    await vi.advanceTimersByTimeAsync(10_000)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
})
