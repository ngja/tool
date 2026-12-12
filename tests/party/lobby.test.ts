// 열린 방 목록(party_list_rooms)과 방 닫기(party_close_room) 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
import { createClient, type SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom } from "./helpers"

type Created = { code: string; host_secret: string; display_key: string }
type LobbyRoom = {
  code: string
  participant_count: number
  max_participants: number
  round_number: number | null
  playing: boolean
  created_at: string
  last_active_at: string
  mine: boolean
  listed: boolean
}
const KEYS = ["code", "created_at", "last_active_at", "listed", "max_participants", "mine", "participant_count", "playing", "round_number"]
const RECT = {
  grid: [
    [1, 2, 3],
    [4, 5, 6],
  ],
  target: 6,
}

async function setup(n: number) {
  const host = (await newAnonClient()).client
  const created = await createPartyRoom<Created>(host, "rect")
  const players: SupabaseClient[] = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    await rpc(client, "party_join_room", { p_code: created.code, p_name: `L${i + 1}` })
    players.push(client)
  }
  return { code: created.code, host, players }
}

const list = (c: SupabaseClient, game = "rect") => rpc<LobbyRoom[]>(c, "party_list_rooms", { p_game: game })
const find = async (c: SupabaseClient, code: string, game = "rect") => (await list(c, game)).find((r) => r.code === code)

describe("열린 방 목록", () => {
  test("공개 방은 누구나(로그인 없이도) 보고, 비공개는 방장만, 다른 게임엔 없다", async () => {
    const a = await setup(2)
    const other = (await newAnonClient()).client

    const seen = await find(other, a.code)
    expect(seen).toMatchObject({ participant_count: 2, round_number: null, playing: false, mine: false, listed: true })
    expect(Object.keys(seen!).sort()).toEqual(KEYS)

    const guest = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } })
    expect(await find(guest, a.code)).toMatchObject({ mine: false })
    expect(await find(other, a.code, "cube")).toBeUndefined()
    expect(await find(a.host, a.code)).toMatchObject({ mine: true })

    await rpc(a.host, "party_update_settings", { p_code: a.code, p_listed: false })
    expect(await find(other, a.code)).toBeUndefined()
    expect(await find(a.host, a.code)).toMatchObject({ mine: true, listed: false })
    const view = await rpc<{ room: { settings: { listed: boolean } } }>(a.host, "party_get_room_view", { p_code: a.code })
    expect(view.room.settings.listed).toBe(false)
    await rpc(a.host, "party_update_settings", { p_code: a.code, p_show_puzzle: false }) // 옛 인자만 줘도 된다
    expect(await find(a.host, a.code)).toMatchObject({ listed: false })
  })

  test("진행 상태와 방 닫기", async () => {
    const a = await setup(2)
    const other = (await newAnonClient()).client

    await rpc(a.host, "party_open_round", { p_code: a.code, p_difficulty: "easy", p_puzzle: RECT })
    expect(await find(other, a.code)).toMatchObject({ round_number: 1, playing: true })
    const roundId = (await rpc<{ round: { id: string } }>(a.host, "party_get_room_view", { p_code: a.code })).round.id
    const me = await rpc<{ participant: { id: string } }>(a.players[0], "party_get_my_view", { p_code: a.code })

    await expect(rpc(a.players[0], "party_close_room", { p_code: a.code })).rejects.toThrow("not_host")
    await rpc(a.host, "party_close_room", { p_code: a.code })
    await rpc(a.host, "party_close_room", { p_code: a.code }) // 두 번 닫아도 된다
    expect(await find(other, a.code)).toBeUndefined()
    expect(await find(a.host, a.code)).toBeUndefined()

    const late = (await newAnonClient()).client
    await expect(rpc(a.players[0], "party_get_my_view", { p_code: a.code })).rejects.toThrow("room_closed")
    await expect(rpc(a.host, "party_get_room_view", { p_code: a.code })).rejects.toThrow("room_closed")
    await expect(rpc(late, "party_join_room", { p_code: a.code, p_name: "늦음" })).rejects.toThrow("room_closed")
    await expect(rpc(a.host, "party_open_round", { p_code: a.code, p_difficulty: "easy", p_puzzle: RECT })).rejects.toThrow("room_closed")
    await expect(rpc(a.host, "party_reveal", { p_code: a.code })).rejects.toThrow("room_closed")
    await expect(rpc(a.players[1], "party_submit_answer", { p_round_id: roundId, p_value: 2 })).rejects.toThrow("room_closed")
    await expect(rpc(a.host, "party_kick", { p_participant_id: me.participant.id })).rejects.toThrow("room_closed")
  })
})
