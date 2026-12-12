"use client"

import { cropHeights, DIFFICULTIES, DIFFICULTY_ORDER, generatePile, pileKey, type CubePile, type Difficulty } from "@/lib/game/cube-count"
import type { BoardProps, PartyGameAdapter } from "../../_party/adapter"
import { CubeStage } from "./cube-stage"
import { SolutionCard } from "./solution-card"

/** 온라인 화면의 큐브 판 회전 속도(혼자 하기에서는 바꿀 수 있다) */
export const DEFAULT_ROTATE_SPEED = 0.4

function CubeBoard({ puzzle, className, children }: BoardProps<CubePile>) {
  return (
    <CubeStage pile={puzzle} speed={DEFAULT_ROTATE_SPEED} className={className}>
      {children}
    </CubeStage>
  )
}

function CubeSolution({ puzzle }: { puzzle: CubePile }) {
  return <SolutionCard pile={puzzle} />
}

export const cubeAdapter: PartyGameAdapter<CubePile> = {
  id: "cube",
  title: "Cube Count",
  name: "큐브 세기",
  basePath: "/game/cube-count",
  difficulties: DIFFICULTY_ORDER.map((d) => ({ id: d, label: DIFFICULTIES[d].label })),
  defaultDifficulty: "normal",
  timeLimits: [0, 15, 30, 60, 90],
  defaultTimeLimit: 30,
  question: "큐브가 모두 몇 개일까요?",
  answerPlaceholder: "큐브 개수",
  showPuzzleLabel: "참가자 휴대폰에도 큐브 보여주기",
  showPuzzleOn: "각자 휴대폰에서 회전하는 큐브를 보며 풀어요. 떨어져 있어도 함께할 수 있어요.",
  showPuzzleOff: "큐브는 이 화면(또는 전광판)에만 나오고, 휴대폰은 답 입력만 해요. 정답 공개 전에는 큐브 모양이 휴대폰으로 가지 않아요.",
  hiddenPuzzleHint: "큰 화면의 큐브를 보고 개수를 세어 보세요",
  generate: (difficulty, prev) => generatePile(difficulty as Difficulty, Math.random, prev ? pileKey(prev) : undefined),
  answerOf: (pile) => pile.total,
  serialize: (pile) => ({ heights: pile.heights }),
  parse: (raw) => {
    const heights = (raw as { heights?: unknown } | null)?.heights
    if (!Array.isArray(heights) || heights.length === 0) return null
    if (!heights.every((row) => Array.isArray(row) && row.every((v) => Number.isInteger(v)))) return null
    const pile = cropHeights(heights as number[][])
    return pile.total > 0 ? pile : null
  },
  Board: CubeBoard,
  Solution: CubeSolution,
}
