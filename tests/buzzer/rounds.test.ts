import { beforeAll, describe, expect, test } from "vitest"
import { currentRoundId, rpc, setupRoom, type RoomFixture } from "./helpers"

type BuzzResult =
  | { ok: true; rank: number | null; delta_ms: number | null }
  | { ok: false; reason: string; penalty_remaining_ms?: number }

type RoomView = {
  changed: boolean
  version: number
  round: { id: string; number: number; status: string; current_turn_participant_id: string | null }
  buzzes: { id: number; participant_id: string; name: string; rank: number; delta_ms: number; result: string | null }[]
  participants: { id: string; name: string; score: number; penalty_remaining_ms: number }[]
  participant_count: number
}

const buzz = (p: RoomFixture["players"][number], roundId: string) =>
  rpc<BuzzResult>(p.client, "buzz", { p_round_id: roundId })
const view = (f: RoomFixture, known?: number) =>
  rpc<RoomView>(f.host, "get_room_view", { p_code: f.code, p_known_version: known ?? null })

describe("라운드와 부저", () => {
  let f: RoomFixture
  let roundId: string

  beforeAll(async () => {
    f = await setupRoom(3)
    roundId = await currentRoundId(f.players[0], f.code)
  })

  test("열리기 전 buzz 는 not_open 이고 기록되지 않는다", async () => {
    expect(await buzz(f.players[0], roundId)).toEqual({ ok: false, reason: "not_open" })
    expect((await view(f)).buzzes).toHaveLength(0)
  })

  test("참여자가 open_round 호출 시 not_host", async () => {
    await expect(rpc(f.players[0].client, "open_round", { p_code: f.code })).rejects.toThrow("not_host")
  })

  test("open 후 A,B,C 순서로 누르면 rank 1,2,3, A의 delta_ms 0, B,C 는 0 이상 증가", async () => {
    await rpc(f.host, "open_round", { p_code: f.code })
    const a = await buzz(f.players[0], roundId)
    const b = await buzz(f.players[1], roundId)
    const c = await buzz(f.players[2], roundId)
    expect(a).toMatchObject({ ok: true, rank: 1, delta_ms: 0 })
    expect(b).toMatchObject({ ok: true, rank: 2 })
    expect(c).toMatchObject({ ok: true, rank: 3 })
    if (!b.ok || !c.ok) throw new Error("unreachable")
    expect(b.delta_ms).toBeGreaterThanOrEqual(0)
    expect(c.delta_ms!).toBeGreaterThanOrEqual(b.delta_ms!)

    const v = await view(f)
    expect(v.buzzes.map((x) => [x.rank, x.name])).toEqual([[1, "P1"], [2, "P2"], [3, "P3"]])
  })

  test("첫 부저를 누른 사람에게 current_turn 이 간다", async () => {
    expect((await view(f)).round.current_turn_participant_id).toBe(f.players[0].participantId)
  })

  test("같은 라운드 두 번째 buzz 는 already_buzzed", async () => {
    expect(await buzz(f.players[0], roundId)).toEqual({ ok: false, reason: "already_buzzed" })
  })

  test("get_my_view: 내 순위와 라운드 상태를 돌려준다", async () => {
    const my = await rpc<{
      joined: boolean
      kicked: boolean
      round: { id: string; status: string; finished: boolean }
      my_buzz: { rank: number | null } | null
      is_my_turn: boolean
      penalty_remaining_ms: number
    }>(f.players[1].client, "get_my_view", { p_code: f.code })
    expect(my).toMatchObject({
      joined: true,
      kicked: false,
      round: { id: roundId, status: "open", finished: false },
      my_buzz: { rank: 2 },
      is_my_turn: false,
      penalty_remaining_ms: 0,
    })
  })

  test("close_round 후 buzz 는 not_open", async () => {
    const late = await setupRoom(1)
    const rid = await currentRoundId(late.players[0], late.code)
    await rpc(late.host, "open_round", { p_code: late.code })
    await rpc(late.host, "close_round", { p_code: late.code })
    expect(await buzz(late.players[0], rid)).toEqual({ ok: false, reason: "not_open" })
  })

  test("next_round 후 이전 round_id 로 buzz 하면 not_current_round", async () => {
    await rpc(f.host, "next_round", { p_code: f.code })
    await rpc(f.host, "open_round", { p_code: f.code })
    expect(await buzz(f.players[1], roundId)).toEqual({ ok: false, reason: "not_current_round" })
    const v = await view(f)
    expect(v.round.number).toBe(2)
    expect(v.round.status).toBe("open")
    expect(v.buzzes).toHaveLength(0)
  })
})

describe("get_room_view 권한과 버전", () => {
  let f: RoomFixture

  beforeAll(async () => {
    f = await setupRoom(1)
  })

  test("get_room_view: 진행자와 등록된 전광판은 가능, 참여자는 not_host", async () => {
    await expect(view(f)).resolves.toMatchObject({ changed: true, participant_count: 1 })
    await expect(rpc(f.display, "get_room_view", { p_code: f.code })).resolves.toMatchObject({ changed: true })
    await expect(rpc(f.players[0].client, "get_room_view", { p_code: f.code })).rejects.toThrow("not_host")
  })

  test("get_room_view: 같은 version 을 넘기면 changed:false", async () => {
    const first = await view(f)
    expect(await view(f, first.version)).toEqual({ changed: false, version: first.version })
    await rpc(f.host, "open_round", { p_code: f.code })
    expect((await view(f, first.version)).changed).toBe(true)
  })
})
