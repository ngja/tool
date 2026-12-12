type Versioned = { changed: true; version: number }
type Unchanged = { changed: false; version: number }

export type PollerOptions<T extends Versioned> = {
  fetch: (knownVersion?: number) => Promise<T | Unchanged>
  intervalFor: (last: T | null) => number
  onData: (data: T) => void
  /** 성공하면 null, 실패하면 그 오류 */
  onError: (error: unknown) => void
  /** true 를 돌려주는 오류(방이 닫힘·없음 등)면 다음 읽기를 예약하지 않는다 */
  stopOn?: (error: unknown) => boolean
}

/**
 * 버전 기반 폴링(React 와 무관한 부분). changed:false 면 onData 를 부르지 않는다.
 * refresh() 는 예약을 취소하고 즉시 한 번 읽는다(멈춘 뒤에도 다시 시작한다).
 */
export function createPoller<T extends Versioned>({ fetch, intervalFor, onData, onError, stopOn }: PollerOptions<T>) {
  let last: T | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let stopped = false

  const run = async () => {
    clearTimeout(timer)
    let halt = false
    try {
      const res = await fetch(last?.version)
      if (stopped) return
      if (res.changed) {
        last = res
        onData(res)
      }
      onError(null)
    } catch (e) {
      if (stopped) return
      onError(e)
      halt = !!stopOn?.(e)
    }
    if (!stopped && !halt) timer = setTimeout(() => void run(), intervalFor(last))
  }

  return {
    start: () => void run(),
    refresh: () => void run(),
    stop: () => {
      stopped = true
      clearTimeout(timer)
    },
  }
}
