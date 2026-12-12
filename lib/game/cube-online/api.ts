"use client"

import { ensureSession, getSupabase, type BuzzerRole } from "@/lib/supabase/client"
import type { Difficulty } from "@/lib/game/cube-count"
import type { CubeErrorCode, CubeMyView, CubeRoomView, CubeRoomViewUnchanged, SubmitResult } from "./types"

const KNOWN_CODES: CubeErrorCode[] = [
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
  "invalid_puzzle",
  "not_authenticated",
]

const MESSAGES: Record<CubeErrorCode, string> = {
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
  invalid_puzzle: "문제를 만들지 못했습니다. 다시 시도해 주세요",
  not_authenticated: "접속 정보를 확인할 수 없습니다. 새로고침해 주세요",
  unknown: "알 수 없는 오류가 발생했습니다. 잠시 후 다시 시도해 주세요",
}

export class CubeError extends Error {
  constructor(public readonly code: CubeErrorCode, detail?: string) {
    super(detail ?? code)
    this.name = "CubeError"
  }
}

/** 어떤 오류든 화면에 보여줄 한국어 문구로 바꾼다 */
export function describeCubeError(error: unknown): string {
  return MESSAGES[error instanceof CubeError ? error.code : "unknown"]
}

export const cubeErrorCode = (error: unknown): CubeErrorCode | null => (error instanceof CubeError ? error.code : null)

export type CubeHostLinks = { host_secret: string; display_key: string }

/** 큐브 세기 온라인 방 RPC. 익명 세션은 부저와 같은 역할별 클라이언트를 쓴다 */
export function cubeApi(role: BuzzerRole) {
  const client = getSupabase(role)

  async function call<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
    await ensureSession(client)
    const { data, error } = await client.rpc(fn, args)
    if (error) {
      const code = KNOWN_CODES.find((c) => c === error.message) ?? "unknown"
      throw new CubeError(code, error.message)
    }
    return data as T
  }

  const first = <T,>(rows: T[]): T => {
    if (!rows?.length) throw new CubeError("unknown", "empty result")
    return rows[0]
  }

  return {
    createRoom: async () =>
      first(await call<{ code: string; host_secret: string; display_key: string }[]>("cube_create_room")),
    claimHost: (code: string, secret: string) => call<void>("cube_claim_host", { p_code: code, p_secret: secret }),
    getHostLinks: async (code: string) => first(await call<CubeHostLinks[]>("cube_get_host_links", { p_code: code })),
    registerDisplay: (code: string, key: string) => call<void>("cube_register_display", { p_code: code, p_key: key }),
    updateSettings: (code: string, settings: { show_pile?: boolean; time_limit?: number }) =>
      call<void>("cube_update_settings", {
        p_code: code,
        p_show_pile: settings.show_pile ?? null,
        p_time_limit: settings.time_limit ?? null,
      }),
    joinRoom: async (code: string, name: string) =>
      first(await call<{ participant_id: string; name: string }[]>("cube_join_room", { p_code: code, p_name: name })),
    openRound: (code: string, difficulty: Difficulty, heights: number[][]) =>
      call<void>("cube_open_round", { p_code: code, p_difficulty: difficulty, p_heights: heights }),
    submitAnswer: (roundId: string, value: number) =>
      call<SubmitResult>("cube_submit_answer", { p_round_id: roundId, p_value: value }),
    reveal: (code: string) => call<void>("cube_reveal", { p_code: code }),
    resetScores: (code: string) => call<void>("cube_reset_scores", { p_code: code }),
    kick: (participantId: string) => call<void>("cube_kick", { p_participant_id: participantId }),
    getRoomView: (code: string, knownVersion?: number) =>
      call<CubeRoomView | CubeRoomViewUnchanged>("cube_get_room_view", {
        p_code: code,
        p_known_version: knownVersion ?? null,
      }),
    getMyView: (code: string) => call<CubeMyView>("cube_get_my_view", { p_code: code }),
  }
}

export type CubeApi = ReturnType<typeof cubeApi>
