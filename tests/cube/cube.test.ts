// 큐브 세기 온라인 방 RPC 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
import type { SupabaseClient } from "@supabase/supabase-js"
import { beforeAll, describe, expect, test } from "vitest"
import { newAnonClient, rpc } from "../buzzer/helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Round = {
  id: string
  number: number
  difficulty: string
  heights: number[][] | null
  total: number | null
  remaining_ms: number | null
  revealed: boolean
  closed: boolean
}
type MyView = {
  joined: boolean
  round: Round | null
  my_answer: { value: number; correct: boolean | null } | null
  submitted_count: number
  results: { name: string; value: number; correct: boolean }[] | null
  standings: { name: string; score: number }[] | null
  participant: { id: string; name: string; score: number } | null
}
type RoomView = {
  changed: boolean
  version: number
  round: Round | null
  participants: { id: string; name: string; score: number; submitted: boolean; answer: number | null; correct: boolean | null }[]
  submitted_count: number
}

const HEIGHTS = [
  [2, 1, 0],
  [3, 1, 1],
]
const TOTAL = 8

type Fixture = { code: string; created: Created; host: SupabaseClient; display: SupabaseClient; players: { client: SupabaseClient; name: string }[] }

async function setup(n: number, settings?: { p_show_pile?: boolean; p_time_limit?: number }): Promise<Fixture> {
  const host = (await newAnonClient()).client
  const [created] = await rpc<Created[]>(host, "cube_create_room")
  if (settings) await rpc(host, "cube_update_settings", { p_code: created.code, ...settings })
  const display = (await newAnonClient()).client
  await rpc(display, "cube_register_display", { p_code: created.code, p_key: created.display_key })
  const players = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    const name = `C${i + 1}`
    await rpc(client, "cube_join_room", { p_code: created.code, p_name: name })
    players.push({ client, name })
  }
  return { code: created.code, created, host, display, players }
}

const myView = (c: SupabaseClient, code: string) => rpc<MyView>(c, "cube_get_my_view", { p_code: code })
const roomView = (c: SupabaseClient, code: string) => rpc<RoomView>(c, "cube_get_room_view", { p_code: code })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("방과 참여", () => {
  test("방을 만들면 6자리 코드, 아직 문제는 없다", async () => {
    const f = await setup(1)
    expect(f.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    const v = await myView(f.players[0].client, f.code)
    expect(v.joined).toBe(true)
    expect(v.round).toBeNull()
  })

  test("부저 RPC 는 큐브 방 코드를 모른다", async () => {
    const f = await setup(0)
    const other = (await newAnonClient()).client
    await expect(rpc(other, "join_room", { p_code: f.code, p_name: "X" })).rejects.toThrow()
  })

  test("같은 이름은 name_taken, 진행자가 아니면 get_room_view 는 not_host", async () => {
    const f = await setup(1)
    const other = (await newAnonClient()).client
    await expect(rpc(other, "cube_join_room", { p_code: f.code, p_name: "C1" })).rejects.toThrow("name_taken")
    await expect(roomView(f.players[0].client, f.code)).rejects.toThrow("not_host")
  })
})

describe("문제 내기", () => {
  let f: Fixture

  beforeAll(async () => {
    f = await setup(1)
  })

  test("진행자만 낼 수 있고, 잘못된 heights 는 invalid_puzzle", async () => {
    await expect(rpc(f.players[0].client, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })).rejects.toThrow("not_host")
    for (const bad of [[], [[0, 0]], [[1, 2], [1]], [[10]], [[1.5]], [["1"]], "x"]) {
      await expect(rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: bad })).rejects.toThrow("invalid_puzzle")
    }
    await expect(rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "extreme", p_heights: HEIGHTS })).rejects.toThrow("invalid_puzzle")
  })

  test("최상(expert) 난이도도 받는다", async () => {
    const g = await setup(0)
    const big = [
      [0, 1, 2, 1, 0],
      [1, 3, 5, 3, 1],
      [2, 5, 6, 5, 2],
      [1, 3, 5, 3, 1],
      [0, 1, 2, 1, 0],
    ]
    await rpc(g.host, "cube_open_round", { p_code: g.code, p_difficulty: "expert", p_heights: big })
    await rpc(g.host, "cube_reveal", { p_code: g.code })
    expect((await roomView(g.host, g.code)).round).toMatchObject({ difficulty: "expert", total: 54 })
  })

  test("정답은 서버가 계산하고, 공개 전에는 아무에게도 주지 않는다", async () => {
    await rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })
    const host = await roomView(f.host, f.code)
    expect(host.round).toMatchObject({ number: 1, difficulty: "easy", heights: HEIGHTS, total: null, revealed: false })
    expect(host.round!.remaining_ms).toBeGreaterThan(25000) // 기본 30초
    const me = await myView(f.players[0].client, f.code)
    expect(me.round).toMatchObject({ heights: HEIGHTS, total: null })
  })
})

describe("답 제출과 공개", () => {
  test("제출·수정·채점·점수, 공개 뒤에는 제출 불가", async () => {
    const f = await setup(3)
    await rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })
    const roundId = (await myView(f.players[0].client, f.code)).round!.id
    const [a, b] = f.players

    await expect(rpc(a.client, "cube_submit_answer", { p_round_id: roundId, p_value: 7 })).resolves.toEqual({ ok: true, value: 7 })
    await expect(rpc(a.client, "cube_submit_answer", { p_round_id: roundId, p_value: TOTAL })).resolves.toEqual({ ok: true, value: TOTAL })
    await rpc(b.client, "cube_submit_answer", { p_round_id: roundId, p_value: 10 })
    await expect(rpc(b.client, "cube_submit_answer", { p_round_id: roundId, p_value: -1 })).resolves.toMatchObject({ ok: false, reason: "invalid_value" })

    const before = await roomView(f.host, f.code)
    expect(before.submitted_count).toBe(2)
    expect(before.participants.find((p) => p.name === "C1")).toMatchObject({ submitted: true, answer: null, correct: null })
    expect((await myView(a.client, f.code)).my_answer).toEqual({ value: TOTAL, correct: null })

    // 마감 전에는 진행자만 공개할 수 있다
    await expect(rpc(a.client, "cube_reveal", { p_code: f.code })).rejects.toThrow("not_host")
    await rpc(f.host, "cube_reveal", { p_code: f.code })
    await rpc(f.host, "cube_reveal", { p_code: f.code }) // 두 번 눌러도 점수는 한 번만

    const after = await roomView(f.host, f.code)
    expect(after.round).toMatchObject({ revealed: true, total: TOTAL, closed: true })
    expect(after.participants.find((p) => p.name === "C1")).toMatchObject({ answer: TOTAL, correct: true, score: 1 })
    expect(after.participants.find((p) => p.name === "C2")).toMatchObject({ answer: 10, correct: false, score: 0 })
    expect(after.participants.find((p) => p.name === "C3")).toMatchObject({ submitted: false, answer: null, score: 0 })

    const mine = await myView(a.client, f.code)
    expect(mine.my_answer).toEqual({ value: TOTAL, correct: true })
    expect(mine.round!.total).toBe(TOTAL)
    expect(mine.results).toEqual([
      { name: "C1", value: TOTAL, correct: true },
      { name: "C2", value: 10, correct: false },
    ])
    expect(mine.standings![0]).toEqual({ name: "C1", score: 1 })

    await expect(rpc(b.client, "cube_submit_answer", { p_round_id: roundId, p_value: TOTAL })).resolves.toMatchObject({ ok: false, reason: "closed" })
  })

  test("새 문제를 내면 이전 문제에는 답을 낼 수 없다", async () => {
    const f = await setup(1)
    await rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })
    const first = (await myView(f.players[0].client, f.code)).round!.id
    await rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "normal", p_heights: [[4]] })
    const view = await myView(f.players[0].client, f.code)
    expect(view.round).toMatchObject({ number: 2, difficulty: "normal" })
    await expect(rpc(f.players[0].client, "cube_submit_answer", { p_round_id: first, p_value: 8 })).resolves.toMatchObject({ ok: false, reason: "not_current_round" })
  })
})

describe("방 설정", () => {
  test("show_pile 을 끄면 공개 전까지 참여자에게 큐브 모양을 주지 않는다", async () => {
    const f = await setup(1, { p_show_pile: false, p_time_limit: 0 })
    await rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })
    const me = await myView(f.players[0].client, f.code)
    expect(me.round).toMatchObject({ heights: null, total: null, remaining_ms: null })
    expect((await roomView(f.display, f.code)).round!.heights).toEqual(HEIGHTS) // 전광판은 받는다
    await rpc(f.host, "cube_reveal", { p_code: f.code })
    expect((await myView(f.players[0].client, f.code)).round).toMatchObject({ heights: HEIGHTS, total: TOTAL })
  })

  test("제한 시간이 지나면 제출이 막히고, 참여자도 공개를 요청할 수 있다", async () => {
    const f = await setup(1, { p_time_limit: 2 })
    await rpc(f.host, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })
    const roundId = (await myView(f.players[0].client, f.code)).round!.id
    await sleep(2500)
    await expect(rpc(f.players[0].client, "cube_submit_answer", { p_round_id: roundId, p_value: TOTAL })).resolves.toMatchObject({ ok: false, reason: "closed" })
    expect((await myView(f.players[0].client, f.code)).round).toMatchObject({ closed: true, revealed: false, remaining_ms: 0 })
    await rpc(f.players[0].client, "cube_reveal", { p_code: f.code })
    expect((await roomView(f.host, f.code)).round).toMatchObject({ revealed: true, total: TOTAL })
  })

  test("잘못된 제한 시간은 invalid_settings, 진행자가 아니면 not_host", async () => {
    const f = await setup(1)
    await expect(rpc(f.host, "cube_update_settings", { p_code: f.code, p_time_limit: 999 })).rejects.toThrow("invalid_settings")
    await expect(rpc(f.players[0].client, "cube_update_settings", { p_code: f.code, p_show_pile: false })).rejects.toThrow("not_host")
  })
})

describe("진행자 권한과 관리", () => {
  test("claim_host 로 진행자가 넘어가고, 점수 초기화·내보내기", async () => {
    const f = await setup(1)
    const next = (await newAnonClient()).client
    await expect(rpc(next, "cube_claim_host", { p_code: f.code, p_secret: "wrong" })).rejects.toThrow("invalid_secret")
    await rpc(next, "cube_claim_host", { p_code: f.code, p_secret: f.created.host_secret })
    await expect(roomView(f.host, f.code)).rejects.toThrow("not_host")

    await rpc(next, "cube_open_round", { p_code: f.code, p_difficulty: "easy", p_heights: HEIGHTS })
    const roundId = (await myView(f.players[0].client, f.code)).round!.id
    await rpc(f.players[0].client, "cube_submit_answer", { p_round_id: roundId, p_value: TOTAL })
    await rpc(next, "cube_reveal", { p_code: f.code })
    expect((await myView(f.players[0].client, f.code)).participant!.score).toBe(1)
    await rpc(next, "cube_reset_scores", { p_code: f.code })
    expect((await myView(f.players[0].client, f.code)).participant!.score).toBe(0)

    const pid = (await myView(f.players[0].client, f.code)).participant!.id
    await rpc(next, "cube_kick", { p_participant_id: pid })
    const kicked = await rpc<{ kicked: boolean; joined: boolean; round: Round | null }>(f.players[0].client, "cube_get_my_view", { p_code: f.code })
    expect(kicked).toMatchObject({ kicked: true, joined: false, round: null })
    await expect(rpc(f.players[0].client, "cube_join_room", { p_code: f.code, p_name: "again" })).rejects.toThrow("kicked")
  })
})
