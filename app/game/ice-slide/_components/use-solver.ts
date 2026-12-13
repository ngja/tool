// 얼음판 대소동: 웹 워커로 최단 해를 구한다 (워커를 못 만들면 메인 스레드에서)

import type { Board, Positions, Target } from "@/lib/game/ice-slide"
import { solve, type SolveResult } from "@/lib/game/ice-slide-solver"
import type { SolveRequest } from "@/lib/game/ice-slide.worker"

export function solveInWorker(board: Board, positions: Positions, target: Target): Promise<SolveResult> {
  const fallback = () => solve(board, positions, target)
  if (typeof Worker === "undefined") return Promise.resolve(fallback())

  let worker: Worker
  try {
    worker = new Worker(new URL("../../../../lib/game/ice-slide.worker.ts", import.meta.url), { type: "module" })
  } catch {
    return Promise.resolve(fallback())
  }

  return new Promise<SolveResult>((resolve) => {
    worker.onmessage = (e: MessageEvent<SolveResult>) => {
      worker.terminate()
      resolve(e.data)
    }
    // 워커 스크립트를 못 불러오거나 안에서 터지면 메인 스레드에서 다시 구한다
    worker.onerror = () => {
      worker.terminate()
      resolve(fallback())
    }
    const request: SolveRequest = { board, positions, target }
    worker.postMessage(request)
  })
}
