/** 공용 온라인 방을 쓰는 게임 */
export type PartyGameId = "cube" | "rect"

export type PartySettings = {
  /** 참여자 휴대폰에도 문제를 보여줄지 */
  show_puzzle: boolean
  /** 문제마다 제한 시간(초). 0 이면 진행자가 공개할 때까지 */
  time_limit: number
}

/** 현재 문제. puzzle 은 보여줘도 될 때만, answer(정답)는 공개 뒤에만 온다 */
export type PartyRound = {
  id: string
  number: number
  difficulty: string
  /** 게임별 문제 데이터(큐브 세기 { heights }, 네모세기 { grid, target }) */
  puzzle: unknown
  answer: number | null
  /** 마감까지 남은 시간(ms). 제한 시간이 없으면 null */
  remaining_ms: number | null
  revealed: boolean
  /** 더 이상 답을 받지 않는지(공개됐거나 마감 시각이 지남) */
  closed: boolean
}

export type PartyParticipant = {
  id: string
  name: string
  score: number
  submitted: boolean
  /** 공개 뒤에만 */
  answer: number | null
  correct: boolean | null
}

/** party_get_room_view: 진행자·전광판 전용 */
export type PartyRoomView = {
  changed: true
  version: number
  room: { code: string; game: PartyGameId; settings: PartySettings & { max_participants: number } }
  round: PartyRound | null
  participants: PartyParticipant[]
  participant_count: number
  submitted_count: number
}

export type PartyRoomViewUnchanged = { changed: false; version: number }

/** party_get_my_view: 참여자 본인 시점 (공개 범위는 서버가 적용) */
export type PartyMyView = {
  game: PartyGameId
  joined: boolean
  kicked: boolean
  participant: { id: string; name: string; score: number } | null
  settings: PartySettings
  round: PartyRound | null
  my_answer: { value: number; correct: boolean | null } | null
  participant_count: number
  submitted_count: number
  results: { name: string; value: number; correct: boolean }[] | null
  standings: { name: string; score: number }[] | null
}

export type SubmitResult =
  | { ok: true; value: number }
  | { ok: false; reason: "not_current_round" | "closed" | "invalid_value" }

export type PartyEventKind = "round_opened" | "revealed" | "settings" | "kicked" | "participant_updated"

/** party:{CODE} 채널 신호. resync 는 재연결·화면 복귀 시 클라이언트가 만드는 합성 이벤트 */
export type PartyEvent =
  | { kind: PartyEventKind; round_id: string | null; round_number: number | null }
  | { kind: "resync" }

export type PartyErrorCode =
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
  | "invalid_game"
  | "not_authenticated"
  | "unknown"
