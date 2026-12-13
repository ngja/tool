// 얼음판 대소동: 최단 해를 메인 스레드 밖에서 구하는 웹 워커

import type { Board, Positions, Target } from "./ice-slide"
import { solve, type SolveResult } from "./ice-slide-solver"

export type SolveRequest = { board: Board; positions: Positions; target: Target }

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<SolveRequest>) => void) | null
  postMessage: (result: SolveResult) => void
}

scope.onmessage = (e) => {
  scope.postMessage(solve(e.data.board, e.data.positions, e.data.target))
}
