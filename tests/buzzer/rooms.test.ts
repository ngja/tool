import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test } from "vitest"
import { newAnonClient, rpc } from "./helpers"

type CreatedRoom = { code: string; host_secret: string; display_key: string }
type Joined = { participant_id: string; name: string }

const one = <T>(rows: T[]): T => {
  expect(rows).toHaveLength(1)
  return rows[0]
}

async function createRoom(client: SupabaseClient): Promise<CreatedRoom> {
  return one(await rpc<CreatedRoom[]>(client, "create_room"))
}

describe("방 만들기와 진행자", () => {
  let host: SupabaseClient
  let other: SupabaseClient
  let room: CreatedRoom

  beforeAll(async () => {
    host = (await newAnonClient()).client
    other = (await newAnonClient()).client
    room = await createRoom(host)
  })

  test("create_room: 6자리 코드와 키를 반환하고 만든 사람이 진행자다", async () => {
    expect(room.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect(room.host_secret.length).toBeGreaterThanOrEqual(32)
    expect(room.display_key.length).toBeGreaterThanOrEqual(32)
    const links = one(await rpc<{ host_secret: string; display_key: string }[]>(host, "get_host_links", { p_code: room.code }))
    expect(links).toEqual({ host_secret: room.host_secret, display_key: room.display_key })
  })

  test("참여자는 get_host_links 를 호출할 수 없다", async () => {
    await expect(rpc(other, "get_host_links", { p_code: room.code })).rejects.toThrow("not_host")
  })

  test("claim_host: 키가 맞으면 진행자가 넘어가고 이전 진행자는 권한을 잃는다", async () => {
    const r = await createRoom(host)
    const next = (await newAnonClient()).client
    await expect(rpc(next, "claim_host", { p_code: r.code, p_secret: "wrong" })).rejects.toThrow("invalid_secret")
    await rpc(next, "claim_host", { p_code: r.code, p_secret: r.host_secret })
    await expect(rpc(next, "get_host_links", { p_code: r.code })).resolves.toHaveLength(1)
    await expect(rpc(host, "get_host_links", { p_code: r.code })).rejects.toThrow("not_host")
  })

  test("register_display: 잘못된 키는 invalid_key", async () => {
    await expect(rpc(other, "register_display", { p_code: room.code, p_key: "wrong" })).rejects.toThrow("invalid_key")
    await expect(rpc(other, "register_display", { p_code: room.code, p_key: room.display_key })).resolves.not.toThrow()
  })
})

describe("참여", () => {
  let host: SupabaseClient
  let room: CreatedRoom

  beforeAll(async () => {
    host = (await newAnonClient()).client
    room = await createRoom(host)
  })

  test("join_room: 같은 uid 재호출은 같은 participant_id", async () => {
    const p = (await newAnonClient()).client
    const first = one(await rpc<Joined[]>(p, "join_room", { p_code: room.code, p_name: "철수" }))
    const again = one(await rpc<Joined[]>(p, "join_room", { p_code: room.code, p_name: "다른이름" }))
    expect(again.participant_id).toBe(first.participant_id)
    expect(again.name).toBe("철수")
  })

  test("join_room: 이름 중복은 name_taken", async () => {
    const a = (await newAnonClient()).client
    const b = (await newAnonClient()).client
    await rpc(a, "join_room", { p_code: room.code, p_name: "영희" })
    await expect(rpc(b, "join_room", { p_code: room.code, p_name: " 영희 " })).rejects.toThrow("name_taken")
  })

  test('join_room: 공백만인 이름과 21자 이름은 invalid_name, 이모지 이름 "🐱고양이"는 허용', async () => {
    const p = (await newAnonClient()).client
    await expect(rpc(p, "join_room", { p_code: room.code, p_name: "   " })).rejects.toThrow("invalid_name")
    await expect(rpc(p, "join_room", { p_code: room.code, p_name: "가".repeat(21) })).rejects.toThrow("invalid_name")
    const ok = one(await rpc<Joined[]>(p, "join_room", { p_code: room.code, p_name: "🐱고양이" }))
    expect(ok.name).toBe("🐱고양이")
  })

  test("join_room: 없는 코드는 room_not_found, 소문자 코드는 대문자로 처리", async () => {
    const p = (await newAnonClient()).client
    await expect(rpc(p, "join_room", { p_code: "ZZZZZZ", p_name: "민수" })).rejects.toThrow("room_not_found")
    const ok = one(await rpc<Joined[]>(p, "join_room", { p_code: room.code.toLowerCase(), p_name: "민수" }))
    expect(ok.name).toBe("민수")
  })

  test("테이블 직접 select 는 빈 결과 또는 권한 오류", async () => {
    for (const table of ["rooms", "room_secrets", "rounds", "participants", "buzzes", "app_config"]) {
      const { data, error } = await host.from(table).select("*")
      expect(error !== null || (data ?? []).length === 0, table).toBe(true)
    }
  })
})
