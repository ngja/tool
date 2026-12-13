"use client"

import { ensureSession, getSupabase, type BuzzerRole } from "@/lib/supabase/client"
import type { Market } from "../hidden-market"
import type { Board, Move, Tiles } from "../ice-slide"
import type {
  IceBidResult,
  IceBoardView,
  IceBoardViewUnchanged,
  IceGiveUpResult,
  IceHostView,
  IceMoveResult,
  IceMyView,
  IceUndoResult,
  MarketBoardView,
  MarketBoardViewUnchanged,
  MarketHostView,
  MarketMyView,
  MarketSettleInput,
  PartyErrorCode,
  PartyGameId,
  PartyLobbyRoom,
  PartyMyView,
  PartyRoomView,
  PartyRoomViewUnchanged,
  SecretResult,
  SubmitPicksResult,
  SubmitResult,
  TradeResult,
} from "./types"

const KNOWN_CODES: PartyErrorCode[] = [
  "room_not_found",
  "room_closed",
  "not_host",
  "invalid_secret",
  "invalid_key",
  "invalid_name",
  "name_taken",
  "room_full",
  "kicked",
  "not_participant",
  "invalid_settings",
  "invalid_puzzle",
  "invalid_game",
  "invalid_participants",
  "too_early",
  "game_started",
  "not_authenticated",
]

const MESSAGES: Record<PartyErrorCode, string> = {
  room_not_found: "방을 찾을 수 없습니다",
  room_closed: "방이 닫혔어요",
  not_host: "진행자 권한이 없습니다",
  invalid_secret: "진행자 링크가 올바르지 않습니다",
  invalid_key: "전광판 링크가 올바르지 않습니다",
  invalid_name: "이름은 1~20자로 입력해 주세요",
  name_taken: "이미 사용 중인 이름입니다",
  room_full: "방이 가득 찼습니다",
  kicked: "진행자가 방에서 내보냈습니다",
  not_participant: "방에 참여하지 않은 사용자입니다",
  invalid_settings: "설정 값이 올바르지 않습니다",
  invalid_puzzle: "문제를 만들지 못했습니다. 다시 시도해 주세요",
  invalid_game: "알 수 없는 게임입니다",
  invalid_participants: "참가자 정보가 바뀌었습니다. 다시 시도해 주세요",
  too_early: "아직 고르기가 시작되지 않았습니다",
  game_started: "게임이 이미 시작됐어요",
  not_authenticated: "접속 정보를 확인할 수 없습니다. 새로고침해 주세요",
  unknown: "알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요",
}

export class PartyError extends Error {
  constructor(public readonly code: PartyErrorCode, detail?: string) {
    super(detail ?? code)
    this.name = "PartyError"
  }
}

/** 어떤 오류든 화면에 보여줄 한국어 문구로 바꾼다 */
export function describePartyError(error: unknown): string {
  return MESSAGES[error instanceof PartyError ? error.code : "unknown"]
}

export const partyErrorCode = (error: unknown): PartyErrorCode | null => (error instanceof PartyError ? error.code : null)

/** 방이 없거나 닫혔다: 다시 시도해도 소용없으니 안내 화면으로 */
export const isGoneError = (error: unknown): boolean => {
  const code = partyErrorCode(error)
  return code === "room_not_found" || code === "room_closed"
}

export type PartyHostLinks = { host_secret: string; display_key: string }

/** 함께하는 게임 공용 온라인 방 RPC. 익명 세션은 부저와 같은 역할별 클라이언트를 쓴다 */
export function partyApi(role: BuzzerRole) {
  const client = getSupabase(role)

  async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    await ensureSession(client)
    const { data, error } = await client.rpc(fn, args)
    if (error) {
      const code = KNOWN_CODES.find((c) => c === error.message) ?? "unknown"
      throw new PartyError(code, error.message)
    }
    return data as T
  }

  const first = <T,>(rows: T[]): T => {
    if (!rows?.length) throw new PartyError("unknown", "empty result")
    return rows[0]
  }

  return {
    createRoom: async (game: PartyGameId) =>
      first(await call<{ code: string; host_secret: string; display_key: string }[]>("party_create_room", { p_game: game })),
    claimHost: (code: string, secret: string) => call<void>("party_claim_host", { p_code: code, p_secret: secret }),
    getHostLinks: async (code: string) => first(await call<PartyHostLinks[]>("party_get_host_links", { p_code: code })),
    registerDisplay: (code: string, key: string) => call<void>("party_register_display", { p_code: code, p_key: key }),
    updateSettings: (code: string, settings: { show_puzzle?: boolean; time_limit?: number; listed?: boolean }) =>
      call<void>("party_update_settings", {
        p_code: code,
        p_show_puzzle: settings.show_puzzle ?? null,
        p_time_limit: settings.time_limit ?? null,
        p_listed: settings.listed ?? null,
      }),
    /** 방장만. 이미 닫혔으면 그대로 성공 */
    closeRoom: (code: string) => call<void>("party_close_room", { p_code: code }),
    joinRoom: async (code: string, name: string) =>
      first(await call<{ participant_id: string; name: string }[]>("party_join_room", { p_code: code, p_name: name })),
    openRound: (code: string, difficulty: string, puzzle: unknown) =>
      call<void>("party_open_round", { p_code: code, p_difficulty: difficulty, p_puzzle: puzzle }),
    submitAnswer: (roundId: string, value: number) =>
      call<SubmitResult>("party_submit_answer", { p_round_id: roundId, p_value: value }),
    openFlagRound: (
      code: string,
      round: { difficulty: string; shown: string[]; grid: string[]; overtime: boolean; stageNo: number; participants: string[] | null },
    ) =>
      call<void>("party_open_flag_round", {
        p_code: code,
        p_difficulty: round.difficulty,
        p_shown: round.shown,
        p_grid: round.grid,
        p_overtime: round.overtime,
        p_stage_no: round.stageNo,
        p_participants: round.participants,
      }),
    openPokerRound: (code: string, round: { board: string[]; shared: string[] }) =>
      call<void>("party_open_poker_round", { p_code: code, p_board: round.board, p_shared: round.shared }),
    /** 만국기: 국기 코드, 기억 포커: 자리 번호(문자열) 두 개 */
    submitPicks: (roundId: string, picks: string[]) => call<SubmitPicksResult>("party_submit_picks", { p_round_id: roundId, p_picks: picks }),
    reveal: (code: string) => call<void>("party_reveal", { p_code: code }),
    resetScores: (code: string) => call<void>("party_reset_scores", { p_code: code }),
    kick: (participantId: string) => call<void>("party_kick", { p_participant_id: participantId }),
    getRoomView: (code: string, knownVersion?: number) =>
      call<PartyRoomView | PartyRoomViewUnchanged>("party_get_room_view", {
        p_code: code,
        p_known_version: knownVersion ?? null,
      }),
    getMyView: (code: string) => call<PartyMyView>("party_get_my_view", { p_code: code }),

    // ── 숨은 규칙 거래소 ──
    configureMarket: (code: string, rounds: number, roundSecs: number) =>
      call<void>("stock_configure", { p_code: code, p_rounds: rounds, p_round_secs: roundSecs }),
    startMarket: (code: string, market: Market) =>
      call<void>("stock_start", { p_code: code, p_companies: market.companies, p_rules: market.rules, p_rule_texts: market.ruleTexts }),
    /** qty > 0 매수, < 0 매도. 실패는 결과의 reason 으로 */
    trade: (code: string, stock: number, qty: number) => call<TradeResult>("stock_trade", { p_code: code, p_stock: stock, p_qty: qty }),
    spendSecret: (code: string, stock: number) => call<SecretResult>("stock_use_secret", { p_code: code, p_stock: stock }),
    closeMarketRound: (code: string, round: number) => call<void>("stock_close_round", { p_code: code, p_round: round }),
    getMarketSettleInput: (code: string, round: number) => call<MarketSettleInput>("stock_get_settle_input", { p_code: code, p_round: round }),
    settleMarketRound: (code: string, round: number, prices: number[]) =>
      call<void>("stock_settle_round", { p_code: code, p_round: round, p_prices: prices }),
    getMarketBoard: (code: string, knownVersion?: number) =>
      call<MarketBoardView | MarketBoardViewUnchanged>("stock_get_board_view", { p_code: code, p_known_version: knownVersion ?? null }),
    getMarketHostView: (code: string) => call<MarketHostView>("stock_get_host_view", { p_code: code }),
    getMarketMyView: (code: string) => call<MarketMyView>("stock_get_my_view", { p_code: code }),

    // 얼음판 대소동(game ice)
    configureIce: (code: string, targetCount: number, mode: "carry" | "random") =>
      call<void>("ice_configure", { p_code: code, p_target_count: targetCount, p_mode: mode }),
    startIce: (code: string, board: Board) =>
      call<void>("ice_start", { p_code: code, p_walls: board.walls, p_targets: board.targets }),
    openIceRound: (
      code: string,
      number: number,
      target: number,
      positions: number[],
      solution: Move[] | null,
      tiles: Tiles,
      bonus: boolean,
    ) =>
      call<void>("ice_open_round", {
        p_code: code,
        p_number: number,
        p_target: target,
        p_positions: positions,
        p_solution: solution === null ? null : solution.map((m) => [m.animal, m.dir]),
        p_tiles: tiles,
        p_bonus: bonus,
      }),
    skipIce: (code: string, number: number) => call<void>("ice_skip", { p_code: code, p_number: number }),
    closeIceBidding: (code: string, number: number) => call<void>("ice_close_bidding", { p_code: code, p_number: number }),
    tickIce: (code: string, number: number) => call<void>("ice_tick", { p_code: code, p_number: number }),
    bidIce: (code: string, value: number) => call<IceBidResult>("ice_bid", { p_code: code, p_value: value }),
    moveIce: (code: string, animal: number, dir: number) =>
      call<IceMoveResult>("ice_move", { p_code: code, p_animal: animal, p_dir: dir }),
    undoIce: (code: string) => call<IceUndoResult>("ice_undo", { p_code: code }),
    giveUpIce: (code: string) => call<IceGiveUpResult>("ice_give_up", { p_code: code }),
    getIceBoard: (code: string, knownVersion?: number) =>
      call<IceBoardView | IceBoardViewUnchanged>("ice_get_board_view", { p_code: code, p_known_version: knownVersion ?? null }),
    getIceHostView: (code: string) => call<IceHostView>("ice_get_host_view", { p_code: code }),
    getIceMyView: (code: string) => call<IceMyView>("ice_get_my_view", { p_code: code }),
  }
}

export type PartyApi = ReturnType<typeof partyApi>

/**
 * 게임 페이지의 열린 방 목록. 보기만 해서 익명 계정이 생기지 않도록 로그인하지 않는다:
 * 이 브라우저에 진행자 세션이 있으면 그 세션으로(내 방 표시), 없으면 로그인 없이 부른다.
 */
export async function listPartyRooms(game: PartyGameId): Promise<PartyLobbyRoom[]> {
  const { data, error } = await getSupabase("host").rpc("party_list_rooms", { p_game: game })
  if (error) {
    const code = KNOWN_CODES.find((c) => c === error.message) ?? "unknown"
    throw new PartyError(code, error.message)
  }
  return (data ?? []) as PartyLobbyRoom[]
}
