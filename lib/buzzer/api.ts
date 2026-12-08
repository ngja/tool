"use client"

import { ensureSession, getSupabase, type BuzzerRole } from "@/lib/supabase/client"
import type {
  BuzzResult,
  BuzzerErrorCode,
  MyView,
  RoomSettings,
  RoomView,
  RoomViewUnchanged,
} from "./types"

const KNOWN_CODES: BuzzerErrorCode[] = [
  "room_not_found",
  "not_host",
  "invalid_secret",
  "invalid_key",
  "invalid_name",
  "name_taken",
  "room_full",
  "kicked",
  "not_participant",
  "invalid_settings",
  "buzz_not_found",
  "not_authenticated",
]

const MESSAGES: Record<BuzzerErrorCode, string> = {
  room_not_found: "방을 찾을 수 없습니다",
  not_host: "진행자 권한이 없습니다",
  invalid_secret: "진행자 링크가 올바르지 않습니다",
  invalid_key: "전광판 링크가 올바르지 않습니다",
  invalid_name: "이름은 1~20자로 입력해 주세요",
  name_taken: "이미 사용 중인 이름입니다",
  room_full: "방이 가득 찼습니다",
  kicked: "진행자가 방에서 내보냈습니다",
  not_participant: "방에 참여하지 않은 사용자입니다",
  invalid_settings: "설정 값이 올바르지 않습니다",
  buzz_not_found: "부저 기록을 찾을 수 없습니다",
  not_authenticated: "접속 정보를 확인할 수 없습니다. 새로고침해 주세요",
  unknown: "알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요",
}

export class BuzzerError extends Error {
  constructor(public readonly code: BuzzerErrorCode, detail?: string) {
    super(detail ?? code)
    this.name = "BuzzerError"
  }
}

export function errorMessage(code: BuzzerErrorCode): string {
  return MESSAGES[code]
}

/** 어떤 오류든 화면에 보여줄 한국어 문구로 바꾼다 */
export function describeError(error: unknown): string {
  return errorMessage(error instanceof BuzzerError ? error.code : "unknown")
}

export type HostLinks = { host_secret: string; display_key: string }

export function buzzerApi(role: BuzzerRole) {
  const client = getSupabase(role)

  async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    await ensureSession(client)
    const { data, error } = await client.rpc(fn, args)
    if (error) {
      const code = KNOWN_CODES.find((c) => c === error.message) ?? "unknown"
      throw new BuzzerError(code, error.message)
    }
    return data as T
  }

  const first = <T,>(rows: T[]): T => {
    if (!rows?.length) throw new BuzzerError("unknown", "empty result")
    return rows[0]
  }

  return {
    createRoom: async () =>
      first(await call<{ code: string; host_secret: string; display_key: string }[]>("create_room")),
    claimHost: (code: string, secret: string) => call<void>("claim_host", { p_code: code, p_secret: secret }),
    getHostLinks: async (code: string) => first(await call<HostLinks[]>("get_host_links", { p_code: code })),
    registerDisplay: (code: string, key: string) => call<void>("register_display", { p_code: code, p_key: key }),
    joinRoom: async (code: string, name: string) =>
      first(await call<{ participant_id: string; name: string }[]>("join_room", { p_code: code, p_name: name })),
    openRound: (code: string) => call<void>("open_round", { p_code: code }),
    closeRound: (code: string) => call<void>("close_round", { p_code: code }),
    nextRound: (code: string) => call<void>("next_round", { p_code: code }),
    buzz: (roundId: string) => call<BuzzResult>("buzz", { p_round_id: roundId }),
    judge: (buzzId: number, correct: boolean) => call<void>("judge", { p_buzz_id: buzzId, p_correct: correct }),
    adjustScore: (participantId: string, delta: number) =>
      call<void>("adjust_score", { p_participant_id: participantId, p_delta: delta }),
    clearPenalty: (participantId: string) => call<void>("clear_penalty", { p_participant_id: participantId }),
    updateSettings: (code: string, partial: Partial<RoomSettings>) =>
      call<void>("update_settings", { p_code: code, p_settings: partial }),
    kick: (participantId: string) => call<void>("kick", { p_participant_id: participantId }),
    getRoomView: (code: string, knownVersion?: number) =>
      call<RoomView | RoomViewUnchanged>("get_room_view", { p_code: code, p_known_version: knownVersion ?? null }),
    getMyView: (code: string) => call<MyView>("get_my_view", { p_code: code }),
  }
}

export type BuzzerApi = ReturnType<typeof buzzerApi>
