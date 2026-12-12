/** 공용 온라인 방을 쓰는 게임 */
export type PartyGameId = "cube" | "rect" | "flag" | "poker"

/** party_list_rooms: 게임 페이지의 열린 방 목록 한 줄 */
export type PartyLobbyRoom = {
  code: string
  participant_count: number
  max_participants: number
  /** 아직 문제를 낸 적이 없으면 null */
  round_number: number | null
  /** 현재 판이 공개 전인지 */
  playing: boolean
  created_at: string
  last_active_at: string
  /** 이 브라우저의 진행자 세션이 만든 방인지 */
  mine: boolean
  /** 목록에 공개 중인지(비공개는 내 방에만 보인다) */
  listed: boolean
}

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
  /** 만국기: 연장전인지, 라운드(또는 연장전) 번호, 참가자(null = 모두), 고를 수 있는 수 */
  overtime: boolean
  stage_no: number | null
  participants: string[] | null
  max_picks: number | null
  /** 문제를 낸 뒤 지난 시간(ms, 서버 기준) */
  elapsed_ms: number
  /** 만국기: 고르기 시작까지 남은 시간(ms, 지났으면 음수) */
  pick_ms: number | null
}

/** 만국기 문제. 참여자는 외우는 동안에만 shown, 고르기 시작 뒤에만 grid 를 받는다(공개 뒤에는 모두) */
export type FlagPuzzle = { shown: string[] | null; grid: string[] | null }

/** 기억 포커 문제(자리 0..15 의 16장, 공유 카드 3장). 참여자는 외우는 동안에만 board, 고르기 시작부터 shared 를 받는다(공개 뒤에는 모두) */
export type PokerPuzzle = { board: string[] | null; shared: string[] | null }

/** 지금 경기에서 공개까지 끝난 라운드(만국기) */
export type PartyHistoryRound = {
  number: number
  overtime: boolean
  stage_no: number | null
  participants: string[] | null
  /** 참여자 id → 점수(답을 낸 사람만) */
  scores: Record<string, number>
  /** 진행자·전광판만 */
  grid: string[] | null
}

export type PartyParticipant = {
  id: string
  name: string
  score: number
  submitted: boolean
  /** 이 라운드 참가자인지(연장전은 동점자만) */
  in_round: boolean
  /** 문제(만국기·기억 포커는 고르기) 시작부터 처음/마지막으로 낸 순간까지 ms, 서버 시계 기준. 안 냈으면 null */
  first_ms: number | null
  last_ms: number | null
  /** 답을 바꿔 다시 낸 횟수 */
  edits: number
  /** 공개 뒤에만 */
  answer: number | null
  correct: boolean | null
  /** 만국기: 고른 국기와 점수(공개 뒤에만) */
  picks: string[] | null
  points: number | null
}

/** party_get_room_view: 진행자·전광판 전용 */
export type PartyRoomView = {
  changed: true
  version: number
  room: { code: string; game: PartyGameId; match_no: number; settings: PartySettings & { max_participants: number; listed: boolean } }
  round: PartyRound | null
  participants: PartyParticipant[]
  participant_count: number
  /** 이번 라운드 참가자 수(연장전은 동점자 수) */
  round_participant_count: number
  submitted_count: number
  /** 만국기만 */
  history: PartyHistoryRound[] | null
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
  /** 이번 라운드 참가자인지(연장전은 동점자만) */
  in_round: boolean | null
  my_answer: { value: number; picks: string[] | null; correct: boolean | null; points: number | null } | null
  participant_count: number
  round_participant_count: number
  submitted_count: number
  /** 공개 뒤에만. picks 는 만국기 국기 코드, 기억 포커 자리 번호(문자열) */
  results: { id: string; name: string; value: number; picks: string[] | null; correct: boolean; points: number | null }[] | null
  standings: { id: string; name: string; score: number }[] | null
  /** 만국기만 */
  history: PartyHistoryRound[] | null
}

export type SubmitResult =
  | { ok: true; value: number }
  | { ok: false; reason: "not_current_round" | "closed" | "invalid_value" }

export type SubmitPicksResult =
  | { ok: true; picks: string[] }
  | { ok: false; reason: "not_current_round" | "closed" | "invalid_value" | "not_in_round" | "not_open" }

export type PartyEventKind = "round_opened" | "revealed" | "settings" | "kicked" | "participant_updated" | "closed"

/** party:{CODE} 채널 신호. resync 는 재연결·화면 복귀 시 클라이언트가 만드는 합성 이벤트 */
export type PartyEvent =
  | { kind: PartyEventKind; round_id: string | null; round_number: number | null }
  | { kind: "resync" }

export type PartyErrorCode =
  | "room_not_found"
  | "room_closed"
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
  | "invalid_participants"
  | "too_early"
  | "not_authenticated"
  | "unknown"
