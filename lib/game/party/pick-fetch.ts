/**
 * 고르기 시간이 되면 새로 불러오기(만국기 판, 기억 포커 공유 카드).
 * pickMs(고르기 시작까지 남은 시간, 지났으면 음수) + delayMs 뒤에 처음 부르고, 멈출 때까지 retryMs 마다 다시 부른다.
 * 요청 하나가 실패해도 그 판 내내 기다리기만 하는 일이 없도록, 받을 것을 받으면 호출한 쪽이 멈춘다(effect 정리).
 */
export function startPickFetch(
  pickMs: number,
  fetch: () => void,
  { delayMs = 150 + Math.random() * 350, retryMs = 1500 }: { delayMs?: number; retryMs?: number } = {},
): () => void {
  let interval: ReturnType<typeof setInterval> | undefined
  const timeout = setTimeout(
    () => {
      fetch()
      interval = setInterval(fetch, retryMs)
    },
    Math.max(0, pickMs) + delayMs,
  )
  return () => {
    clearTimeout(timeout)
    clearInterval(interval)
  }
}
