// 함께하는 게임 통합 테스트 공용 도우미.
import type { SupabaseClient } from "@supabase/supabase-js"
import { afterAll } from "vitest"
import { rpc } from "../buzzer/helpers"

const created: { host: SupabaseClient; code: string }[] = []

/**
 * 방을 만들고, 이 테스트 파일이 끝나면 그 방을 닫는다.
 * 새 방은 열린 방 목록에 공개되므로, 닫지 않으면 실제 사용자에게 테스트 방이 보인다.
 */
export async function createPartyRoom<T extends { code: string }>(host: SupabaseClient, game: string): Promise<T> {
  const [room] = await rpc<T[]>(host, "party_create_room", { p_game: game })
  created.push({ host, code: room.code })
  return room
}

/** 진행자가 넘어간 방(party_claim_host)은 새 진행자로 닫는다 */
export function setPartyRoomHost(code: string, host: SupabaseClient) {
  for (const r of created) if (r.code === code) r.host = host
}

// 모듈은 테스트 파일마다 따로 불러와지므로(vitest 기본 격리) 이 훅은 불러온 파일의 끝에 한 번 돈다.
// 닫기는 같은 방에 여러 번 해도 되고, 하나가 실패해도 나머지는 닫는다. 못 닫은 방이 있으면 테스트 실행을 실패로 만든다.
afterAll(async () => {
  const rooms = created.splice(0)
  const results = await Promise.allSettled(rooms.map((r) => rpc(r.host, "party_close_room", { p_code: r.code })))
  const failed = rooms.filter((_, i) => results[i].status === "rejected").map((r) => r.code)
  if (failed.length > 0) throw new Error(`테스트 방을 닫지 못했어요: ${failed.join(", ")}`)
}, 30000)
