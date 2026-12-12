import type { Difficulty } from "@/lib/game/cube-count"

export type CubeSettings = {
  /** 참여자 휴대폰에도 회전하는 큐브를 보여줄지 */
  show_pile: boolean
  /** 문제마다 제한 시간(초). 0 이면 진행자가 공개할 때까지 */
  time_limit: number
}

/** 현재 문제. heights 는 보여줘도 될 때만, total 은 공개 뒤에만 온다 */
export type CubeRound = {
  id: string
  number: number
  difficulty: Difficulty
  heights: number[][] | null
  total: number | null
  /** 마감까지 남은 시간(ms). 제한 시간이 없으면 null */
  remaining_ms: number | null
  revealed: boolean
  /** 더 이상 답을 받지 않는지(공개됐거나 마감 시각이 지남) */
  closed: boolean
}

export type CubeParticipant = {
  id: string
  name: string
  score: number
  submitted: boolean
  /** 공개 뒤에만 */
  answer: number | null
  correct: boolean | null
}

/** cube_get_room_view: 진행자·전광판 전용 */
export type CubeRoomView = {
  changed: true
  version: number
  room: { code: string; settings: CubeSettings & { max_participants: number } }
  round: CubeRound | null
  participants: CubeParticipant[]
  participant_count: number
  submitted_count: number
}

export type CubeRoomViewUnchanged = { changed: false; version: number }

/** cube_get_my_view: 참여자 본인 시점 (공개 범위는 서버가 적용) */
export type CubeMyView = {
  joined: boolean
  kicked: boolean
  participant: { id: string; name: string; score: number } | null
  settings: CubeSettings
  round: CubeRound | null
  my_answer: { value: number; correct: boolean | null } | null
  participant_count: number
  submitted_count: number
  results: { name: string; value: number; correct: boolean }[] | null
  standings: { name: string; score: number }[] | null
}

export type SubmitResult =
  | { ok: true; value: number }
  | { ok: false; reason: "not_current_round" | "closed" | "invalid_value" }

export type CubeEventKind = "round_opened" | "revealed" | "settings" | "kicked" | "participant_updated"

/** cube:{CODE} 채널 신호. resync 는 재연결·화면 복귀 시 클라이언트가 만드는 합성 이벤트 */
export type CubeEvent =
  | { kind: CubeEventKind; round_id: string | null; round_number: number | null }
  | { kind: "resync" }

export type CubeErrorCode =
  | "room_not_found"
  | "not_host"
  | "invalid_secret"
  | "invalid_key"
  | "invalid_name"
  | "name_taken"
  | "room_full"
  | "kicked"
  | "not_participant"
  | "invalid_settings"
  | "invalid_puzzle"
  | "not_authenticated"
  | "unknown"
