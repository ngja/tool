"use client"

import {
  countRectangles,
  generateRectPuzzle,
  parseRectPuzzle,
  RECT_DIFFICULTIES,
  RECT_DIFFICULTY_ORDER,
  rectKey,
  type RectDifficulty,
  type RectPuzzle,
} from "@/lib/game/rect-count"
import type { PartyGameAdapter } from "../../_party/adapter"
import { RectBoard } from "./rect-board"
import { RectSolution } from "./rect-solution"

export const rectAdapter: PartyGameAdapter<RectPuzzle> = {
  id: "rect",
  title: "Rect Count",
  name: "네모세기",
  basePath: "/game/rect-count",
  difficulties: RECT_DIFFICULTY_ORDER.map((d) => ({ id: d, label: RECT_DIFFICULTIES[d].label })),
  defaultDifficulty: "normal",
  timeLimits: [0, 30, 60, 90, 120],
  defaultTimeLimit: 60,
  question: "합이 타깃 넘버가 되는 직사각형은 몇 개일까요?",
  answerPlaceholder: "직사각형 개수",
  showPuzzleLabel: "참가자 휴대폰에도 숫자판 보여주기",
  showPuzzleOn: "각자 휴대폰에서 숫자판을 보며 풀어요. 떨어져 있어도 함께할 수 있어요.",
  showPuzzleOff: "숫자판은 이 화면(또는 전광판)에만 나오고, 휴대폰은 답 입력만 해요. 정답 공개 전에는 숫자판이 휴대폰으로 가지 않아요.",
  hiddenPuzzleHint: "큰 화면의 숫자판을 보고 직사각형을 세어 보세요",
  generate: (difficulty, prev) => generateRectPuzzle(difficulty as RectDifficulty, Math.random, prev ? rectKey(prev) : undefined),
  answerOf: (p) => countRectangles(p.grid, p.target),
  serialize: (p) => ({ grid: p.grid, target: p.target }),
  parse: parseRectPuzzle,
  Board: RectBoard,
  Solution: RectSolution,
}
