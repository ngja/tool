import type { PartyParticipant } from "./types"

/** 진행자·전광판 "제출 현황" 한 줄 */
export type SubmissionRow = {
  id: string
  name: string
  /** 낸 순서(1부터). 안 냈으면 null */
  rank: number | null
  /** 문제(고르기) 시작부터 처음 낸 순간까지 */
  firstMs: number | null
  /** 마지막으로 낸 순간까지 */
  lastMs: number | null
  /** 답을 바꿔 다시 낸 횟수 */
  edits: number
  /** waiting = 아직 안 냄(진행 중), missing = 안 내고 공개됨 */
  status: "submitted" | "waiting" | "missing"
}

/**
 * 이번 판 대상만, 낸 사람은 처음 시각 순(같으면 이름순)으로 순위를 매기고 안 낸 사람은 아래에.
 * 안 낸 사람은 공개됐거나 마감됐으면 "미제출", 아니면 "대기"
 */
export function submissionRows(
  participants: Pick<PartyParticipant, "id" | "name" | "in_round" | "first_ms" | "last_ms" | "edits">[],
  revealed: boolean,
  closed = false,
): SubmissionRow[] {
  const inRound = participants.filter((p) => p.in_round)
  // first_ms 가 아예 없는 응답(시간 칸이 없는 서버)도 안 낸 것으로 본다
  const done = inRound
    .filter((p) => p.first_ms != null)
    .sort((a, b) => a.first_ms! - b.first_ms! || a.name.localeCompare(b.name, "ko"))
  const pending = inRound.filter((p) => p.first_ms == null)
  return [
    ...done.map((p, i) => ({ id: p.id, name: p.name, rank: i + 1, firstMs: p.first_ms, lastMs: p.last_ms, edits: p.edits, status: "submitted" as const })),
    ...pending.map((p) => ({ id: p.id, name: p.name, rank: null, firstMs: null, lastMs: null, edits: p.edits, status: revealed || closed ? ("missing" as const) : ("waiting" as const) })),
  ]
}

/** 2849 → "2.8초", 65200 → "1분 5.2초" (0.1초 단위 반올림) */
export function formatSubmitTime(ms: number): string {
  const tenths = Math.round(Math.max(0, ms) / 100)
  const minutes = Math.floor(tenths / 600)
  const seconds = ((tenths % 600) / 10).toFixed(1)
  return minutes > 0 ? `${minutes}분 ${seconds}초` : `${seconds}초`
}
