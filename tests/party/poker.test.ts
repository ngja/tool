// 기억 포커 온라인 방(party_* + poker 라운드) RPC 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
// 문제를 낸 뒤 25초(안내 5 + 암기 20)가 지나야 고를 수 있어, 고르기 뒤 검사는 한 테스트에서 한 번만 기다린다.
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { pokerTimeline } from "@/lib/game/memory-poker"
import { newAnonClient, rpc } from "../buzzer/helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Round = {
  id: string
  puzzle: { board: string[] | null; shared: string[] | null } | null
  revealed: boolean
  max_picks: number
  elapsed_ms: number
  pick_ms: number
}
type MyView = {
  game: string
  round: Round | null
  my_answer: { picks: string[] | null; points: number | null } | null
  participant: { id: string; score: number } | null
  results: { id: string; name: string; picks: string[] | null; points: number | null }[] | null
}
type RoomView = {
  room: { game: string }
  round: Round | null
  participants: { id: string; score: number; submitted: boolean; picks: string[] | null; points: number | null; first_ms: number | null; last_ms: number | null; edits: number }[]
  submitted_count: number
}

// 자리 0,1 = A A, 2,3 = K K. 공유 As Ks 7d 이면 [0,1] = A 트리플(가장 좋은 패), [2,3] = K 트리플
const BOARD = ["Ah", "Ad", "Kh", "Kd", "2c", "3c", "4d", "6h", "8s", "Td", "Js", "5h", "7c", "9d", "Qh", "Jd"]
const SHARED = ["As", "Ks", "7d"]

type Fixture = { code: string; host: SupabaseClient; players: { client: SupabaseClient; id: string }[] }

async function setup(n: number, settings?: { p_show_puzzle?: boolean; p_time_limit?: number }): Promise<Fixture> {
  const host = (await newAnonClient()).client
  const [created] = await rpc<Created[]>(host, "party_create_room", { p_game: "poker" })
  if (settings) await rpc(host, "party_update_settings", { p_code: created.code, ...settings })
  const players = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    const [joined] = await rpc<{ participant_id: string }[]>(client, "party_join_room", { p_code: created.code, p_name: `K${i + 1}` })
    players.push({ client, id: joined.participant_id })
  }
  return { code: created.code, host, players }
}

const open = (f: Fixture, args: Record<string, unknown> = {}) => rpc(f.host, "party_open_poker_round", { p_code: f.code, p_board: BOARD, p_shared: SHARED, ...args })
const myView = (c: SupabaseClient, code: string) => rpc<MyView>(c, "party_get_my_view", { p_code: code })
const roomView = (c: SupabaseClient, code: string) => rpc<RoomView>(c, "party_get_room_view", { p_code: code })
const submit = (c: SupabaseClient, roundId: string, picks: string[]) =>
  rpc<{ ok: boolean; reason?: string; picks?: string[] }>(c, "party_submit_picks", { p_round_id: roundId, p_picks: picks })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("기억 포커 라운드 열기", () => {
  test("카드 검사: 장수·중복·형식, 진행자만, 포커 방에서만", async () => {
    const f = await setup(1)
    const bad: Record<string, unknown>[] = [
      { p_board: BOARD.slice(0, 15) },
      { p_shared: SHARED.slice(0, 2) },
      { p_shared: ["As", "Ks", "Ah"] }, // 판과 겹침
      { p_board: [...BOARD.slice(0, 15), "Ah"] }, // 판 안에서 겹침
      { p_board: [...BOARD.slice(0, 15), "1x"] },
      { p_shared: ["As", "Ks", "10d"] },
    ]
    for (const args of bad) await expect(open(f, args), JSON.stringify(args)).rejects.toThrow("invalid_puzzle")
    await expect(rpc(f.players[0].client, "party_open_poker_round", { p_code: f.code, p_board: BOARD, p_shared: SHARED })).rejects.toThrow("not_host")
    const other = (await newAnonClient()).client
    const [flag] = await rpc<Created[]>(other, "party_create_room", { p_game: "flag" })
    await expect(rpc(other, "party_open_poker_round", { p_code: flag.code, p_board: BOARD, p_shared: SHARED })).rejects.toThrow("invalid_game")
    // 포커 방에서 다른 게임 RPC 는 못 쓴다
    await expect(rpc(f.host, "party_open_round", { p_code: f.code, p_difficulty: "easy", p_puzzle: { heights: [] } })).rejects.toThrow("invalid_puzzle")
  })

  test("고르기 전: 안내 동안 참여자는 카드를 못 받고, 제출·공개는 막힌다", async () => {
    const f = await setup(1)
    await open(f)
    const mine = await myView(f.players[0].client, f.code)
    expect(mine.game).toBe("poker")
    // 안내 5초 동안엔 16장도 아직 안 준다(외우기가 시작되면 준다: server-minors.test.ts)
    expect(mine.round).toMatchObject({ puzzle: { board: null, shared: null }, revealed: false, max_picks: 2 })
    const expected = pokerTimeline().pickAtMs
    expect(mine.round!.pick_ms).toBeGreaterThan(expected - 5000)
    expect(mine.round!.pick_ms).toBeLessThanOrEqual(expected)
    expect((await roomView(f.host, f.code)).round!.puzzle).toEqual({ board: BOARD, shared: SHARED })

    await expect(submit(f.players[0].client, mine.round!.id, ["0", "1"])).resolves.toMatchObject({ ok: false, reason: "not_open" })
    await expect(rpc(f.host, "party_reveal", { p_code: f.code })).rejects.toThrow("too_early")

    const g = await setup(1, { p_show_puzzle: false })
    await open(g)
    expect((await myView(g.players[0].client, g.code)).round!.puzzle).toEqual({ board: null, shared: null })
  })
})

describe("고르기와 채점", () => {
  test("고르기 시간엔 공유 카드만, 최고 족보 모두 1점, 1인 방은 가장 좋은 패일 때만", async () => {
    const a = await setup(4)
    const solo1 = await setup(1)
    const solo2 = await setup(1)
    const k = await setup(3)
    await Promise.all([open(a), open(solo1), open(solo2), open(k)])
    const ra = (await myView(a.players[0].client, a.code)).round!
    const r1 = (await myView(solo1.players[0].client, solo1.code)).round!
    const r2 = (await myView(solo2.players[0].client, solo2.code)).round!
    await sleep(Math.max(ra.pick_ms, r1.pick_ms, r2.pick_ms) + 800)

    // 고르기 시간: 판은 안 주고 공유 카드만
    expect((await myView(a.players[0].client, a.code)).round!.puzzle).toEqual({ board: null, shared: SHARED })

    const [p1, p2, p3] = a.players
    expect(await submit(p1.client, ra.id, ["0"])).toMatchObject({ ok: false, reason: "invalid_value" })
    expect(await submit(p1.client, ra.id, ["0", "0"])).toMatchObject({ ok: false, reason: "invalid_value" })
    expect(await submit(p1.client, ra.id, ["0", "16"])).toMatchObject({ ok: false, reason: "invalid_value" })
    expect(await submit(p1.client, ra.id, ["0", "1", "2"])).toMatchObject({ ok: false, reason: "invalid_value" })
    expect(await submit(p1.client, ra.id, ["2", "3"])).toMatchObject({ ok: true })
    expect(await submit(p1.client, ra.id, ["0", "1"])).toMatchObject({ ok: true }) // 마감 전엔 바꿀 수 있다
    expect(await submit(p2.client, ra.id, ["1", "0"])).toMatchObject({ ok: true })
    expect(await submit(p3.client, ra.id, ["2", "3"])).toMatchObject({ ok: true })
    // p4 는 안 고른다
    expect((await myView(p1.client, a.code)).my_answer).toMatchObject({ picks: ["0", "1"] })

    await rpc(a.host, "party_reveal", { p_code: a.code })
    await rpc(a.host, "party_reveal", { p_code: a.code }) // 두 번 눌러도 한 번만 채점
    const after = await roomView(a.host, a.code)
    const byId = (id: string) => after.participants.find((p) => p.id === id)!
    expect(byId(p1.id)).toMatchObject({ points: 1, score: 1 })
    expect(byId(p2.id)).toMatchObject({ points: 1, score: 1 })
    expect(byId(p3.id)).toMatchObject({ points: 0, score: 0 })
    expect(byId(a.players[3].id)).toMatchObject({ points: null, score: 0 })
    // 제출 기록: 기준은 고르기 시작(pick_at)이라 25초 대기가 들어가지 않는다, 고친 사람만 edits
    expect(byId(p1.id).edits).toBe(1)
    expect(byId(p1.id).first_ms).toBeGreaterThanOrEqual(0)
    expect(byId(p1.id).first_ms!).toBeLessThan(30000)
    expect(byId(p1.id).last_ms!).toBeGreaterThanOrEqual(byId(p1.id).first_ms!)
    expect(byId(p2.id).edits).toBe(0)
    expect(byId(a.players[3].id)).toMatchObject({ first_ms: null, last_ms: null, edits: 0 })

    const mine = await myView(p3.client, a.code)
    expect(mine.round!.puzzle).toEqual({ board: BOARD, shared: SHARED })
    expect(mine.my_answer).toMatchObject({ points: 0 })
    expect(mine.results!.find((r) => r.id === p1.id)).toMatchObject({ picks: ["0", "1"], points: 1 })

    // 1인 방: K 트리플은 가장 좋은 패가 아니라 0점, A 트리플은 1점
    await submit(solo1.players[0].client, r1.id, ["2", "3"])
    await submit(solo2.players[0].client, r2.id, ["0", "1"])
    await rpc(solo1.host, "party_reveal", { p_code: solo1.code })
    await rpc(solo2.host, "party_reveal", { p_code: solo2.code })
    expect((await roomView(solo1.host, solo1.code)).participants[0]).toMatchObject({ points: 0, score: 0 })
    expect((await roomView(solo2.host, solo2.code)).participants[0]).toMatchObject({ points: 1, score: 1 })

    // 내보낸 사람의 답은 승부에서 빠진다: 가장 좋은 패를 낸 사람을 내보내면 남은 사람 중 최고가 이긴다
    const rk = (await myView(k.players[0].client, k.code)).round!
    await submit(k.players[0].client, rk.id, ["0", "1"]) // A 트리플(내보낼 사람)
    await submit(k.players[1].client, rk.id, ["2", "3"]) // K 트리플
    await submit(k.players[2].client, rk.id, ["4", "5"]) // 낮은 패
    await rpc(k.host, "party_kick", { p_participant_id: k.players[0].id })
    await rpc(k.host, "party_reveal", { p_code: k.code })
    const kv = await roomView(k.host, k.code)
    expect(kv.participants.find((p) => p.id === k.players[1].id)).toMatchObject({ points: 1, score: 1 })
    expect(kv.participants.find((p) => p.id === k.players[2].id)).toMatchObject({ points: 0, score: 0 })
  }, 60000)
})
