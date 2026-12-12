import type { ComponentType, ReactNode } from "react"
import type { PartyGameId } from "@/lib/game/party/types"

export type BoardProps<P> = {
  puzzle: P | null
  className?: string
  /** 판 위에 겹칠 내용(라운드, 남은 시간, 정답 등) */
  children?: ReactNode
}

/**
 * "문제를 보여주고 → 모두 숫자로 답하고 → 정답 공개" 게임 하나를 공용 화면(혼자 하기, 진행자, 참가자, 전광판)에 끼우는 설정.
 * P 는 게임의 문제 데이터(큐브 세기: 더미, 네모세기: 숫자판과 타깃).
 */
export type PartyGameAdapter<P> = {
  id: PartyGameId
  /** 영문 제목(페이지 제목) */
  title: string
  /** 한글 이름 */
  name: string
  basePath: string
  difficulties: { id: string; label: string }[]
  defaultDifficulty: string
  timeLimits: number[]
  defaultTimeLimit: number
  /** 문제가 없을 때 판 위에 띄우는 질문 */
  question: string
  /** 답 입력칸 안내 */
  answerPlaceholder: string
  /** 참가자 휴대폰에 문제를 보여줄지 설정의 이름과 설명 */
  showPuzzleLabel: string
  showPuzzleOn: string
  showPuzzleOff: string
  /** 휴대폰에 문제를 보여주지 않을 때 참가자 화면 안내 */
  hiddenPuzzleHint: string
  /** 새 문제. prev 와 같은 문제는 피한다 */
  generate: (difficulty: string, prev: P | null) => P
  answerOf: (puzzle: P) => number
  /** 서버에 보낼 문제 데이터 */
  serialize: (puzzle: P) => unknown
  /** 서버에서 받은 문제 데이터. 모양이 틀리면 null */
  parse: (raw: unknown) => P | null
  Board: ComponentType<BoardProps<P>>
  Solution: ComponentType<{ puzzle: P }>
}

export const difficultyLabel = <P,>(adapter: PartyGameAdapter<P>, id: string | null | undefined) =>
  adapter.difficulties.find((d) => d.id === id)?.label ?? null
