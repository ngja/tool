export type RoundStatus = "locked" | "open" | "closed"
export type DisplayMode = "first_only" | "full_order"
export type BuzzJudgement = "correct" | "wrong" | null

export type RoomSettings = {
  display_mode: DisplayMode
  send_results_to_participants: boolean
  scoring_enabled: boolean
  pass_on_wrong: boolean
  penalty_enabled: boolean
  penalty_seconds: number
  max_participants: number
}

export type RoundInfo = {
  id: string
  number: number
  status: RoundStatus
  opened_at: string | null
  current_turn_participant_id: string | null
  winner_participant_id: string | null
  finished_at: string | null
}

export type RankedBuzz = {
  id: number
  participant_id: string
  name: string
  rank: number
  delta_ms: number
  result: BuzzJudgement
}

export type ParticipantSummary = {
  id: string
  name: string
  score: number
  penalty_remaining_ms: number
}

/** get_room_view: 진행자·전광판 전용 */
export type RoomView = {
  changed: true
  version: number
  room: { code: string; settings: RoomSettings }
  round: RoundInfo
  buzzes: RankedBuzz[]
  participants: ParticipantSummary[]
  participant_count: number
}

export type RoomViewUnchanged = { changed: false; version: number }

/** get_my_view: 참여자 본인 시점 (공개 범위는 서버가 적용) */
export type MyView = {
  joined: boolean
  kicked: boolean
  participant: { id: string; name: string; score: number } | null
  settings: Pick<RoomSettings, "display_mode" | "send_results_to_participants" | "scoring_enabled">
  round: { id: string; number: number; status: RoundStatus; finished: boolean }
  my_buzz: { rank: number | null; delta_ms: number | null; result: BuzzJudgement } | null
  is_my_turn: boolean
  penalty_remaining_ms: number
  results: { winner_name: string | null; buzzes: { name: string; rank: number; result: BuzzJudgement }[] } | null
}

export type BuzzResult =
  | { ok: true; rank: number | null; delta_ms: number | null }
  | { ok: false; reason: "not_open" | "already_buzzed" | "not_current_round" }
  | { ok: false; reason: "penalty"; penalty_remaining_ms: number }

export type RoomEventKind =
  | "round_opened"
  | "round_closed"
  | "round_next"
  | "judged"
  | "settings"
  | "kicked"
  | "participant_updated"

/** room:{CODE} 채널 신호. resync 는 재연결·화면 복귀 시 클라이언트가 만드는 합성 이벤트 */
export type RoomEvent =
  | { kind: RoomEventKind; round_id: string; round_number: number; status: RoundStatus }
  | { kind: "resync" }

export type BuzzerErrorCode =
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
  | "buzz_not_found"
  | "not_authenticated"
  | "unknown"
