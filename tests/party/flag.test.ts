// 만국기 온라인 방(party_* + flag 라운드) RPC 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
// 하 난이도는 문제를 낸 뒤 23초(안내 5 + 국기 5개×3번 15 + 대기 3)가 지나야 고를 수 있어, 고르기 뒤 검사는 한 테스트에서 한 번만 기다린다.
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { FLAG_DIFFICULTIES, flagTimeline } from "@/lib/game/flag-memory"
import { newAnonClient, rpc } from "../buzzer/helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Round = {
  id: string
  puzzle: { shown: string[] | null; grid: string[] | null } | null
  answer: number | null
  revealed: boolean
  overtime: boolean
  stage_no: number
  participants: string[] | null
  max_picks: number
  elapsed_ms: number
  pick_ms: number
}
type MyView = {
  game: string
  in_round: boolean | null
  round: Round | null
  my_answer: { value: number; picks: string[] | null; points: number | null } | null
  participant: { id: string; score: number } | null
  history: { number: number; overtime: boolean; scores: Record<string, number>; grid: string[] | null }[] | null
}
type RoomView = {
  room: { game: string; match_no: number }
  round: Round | null
  participants: { id: string; name: string; score: number; submitted: boolean; in_round: boolean; picks: string[] | null; points: number | null }[]
  round_participant_count: number
  submitted_count: number
  history: { number: number; overtime: boolean; scores: Record<string, number>; grid: string[] | null }[]
}

const CODES = "kr jp us fr de br ca mx it es gb cn in au nz ar eg ng ke za se no fi dk pl cz at ch be pt gr tr ru ua sa ir".split(" ")
// 외울 국기 kr jp us fr de 중 판에는 us fr de 3개만
const EASY = { shown: CODES.slice(0, 5), grid: CODES.slice(2, 18) }

type Fixture = { code: string; host: SupabaseClient; display: SupabaseClient; players: { client: SupabaseClient; id: string; name: string }[] }

async function setup(n: number, settings?: { p_show_puzzle?: boolean; p_time_limit?: number }): Promise<Fixture> {
  const host = (await newAnonClient()).client
  const [created] = await rpc<Created[]>(host, "party_create_room", { p_game: "flag" })
  if (settings) await rpc(host, "party_update_settings", { p_code: created.code, ...settings })
  const display = (await newAnonClient()).client
  await rpc(display, "party_register_display", { p_code: created.code, p_key: created.display_key })
  const players = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    const name = `F${i + 1}`
    const [joined] = await rpc<{ participant_id: string }[]>(client, "party_join_room", { p_code: created.code, p_name: name })
    players.push({ client, id: joined.participant_id, name })
  }
  return { code: created.code, host, display, players }
}

const open = (f: Fixture, args: Record<string, unknown>) =>
  rpc(f.host, "party_open_flag_round", { p_code: f.code, p_difficulty: "easy", p_shown: EASY.shown, p_grid: EASY.grid, ...args })
const myView = (c: SupabaseClient, code: string) => rpc<MyView>(c, "party_get_my_view", { p_code: code })
const roomView = (c: SupabaseClient, code: string) => rpc<RoomView>(c, "party_get_room_view", { p_code: code })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("만국기 라운드 열기", () => {
  test("문제 검사: 개수·중복·판에 섞인 외울 국기 수·코드 형식·난이도·참가자", async () => {
    const f = await setup(1)
    const bad: Record<string, unknown>[] = [
      { p_shown: CODES.slice(0, 4) }, // 하는 5개
      { p_grid: EASY.grid.slice(0, 15) }, // 하는 16칸
      { p_grid: CODES.slice(0, 16) }, // 외울 국기가 판에 5개 다 있다(하는 3개만)
      { p_grid: CODES.slice(3, 19) }, // 판에 2개뿐
      { p_shown: [...CODES.slice(0, 4), "zz"] }, // 판에 섞인 외울 국기가 2개가 된다
      { p_grid: [...EASY.grid.slice(0, 15), EASY.grid[0]] }, // 판 중복
      { p_grid: [...EASY.grid.slice(0, 15), "KOR"] },
      { p_shown: ["kr", "jp", "us", "fr", "DE"] },
      { p_difficulty: "expert" },
      { p_stage_no: 0 },
      { p_participants: [] },
      { p_participants: ["00000000-0000-0000-0000-000000000000"] },
    ]
    for (const args of bad) await expect(open(f, args), JSON.stringify(args)).rejects.toThrow(/invalid_puzzle|invalid_participants/)
    // 숫자 답 게임용 RPC 는 만국기 방에서 쓸 수 없다
    await expect(rpc(f.host, "party_open_round", { p_code: f.code, p_difficulty: "easy", p_puzzle: EASY })).rejects.toThrow("invalid_puzzle")
    await expect(rpc(f.players[0].client, "party_open_flag_round", { p_code: f.code, p_difficulty: "easy", p_shown: EASY.shown, p_grid: EASY.grid })).rejects.toThrow("not_host")
    // 다른 게임 방에서는 만국기 라운드를 열 수 없다
    const other = (await newAnonClient()).client
    const [rect] = await rpc<Created[]>(other, "party_create_room", { p_game: "rect" })
    await expect(rpc(other, "party_open_flag_round", { p_code: rect.code, p_difficulty: "easy", p_shown: EASY.shown, p_grid: EASY.grid })).rejects.toThrow("invalid_game")
  })

  test("고르기 전: 참여자는 외울 국기만(설정이 켜져 있을 때), 판은 못 받고, 고르기·공개는 막힌다", async () => {
    const f = await setup(1)
    await open(f, {})
    const mine = await myView(f.players[0].client, f.code)
    expect(mine.game).toBe("flag")
    expect(mine.round).toMatchObject({ puzzle: { shown: EASY.shown, grid: null }, revealed: false, overtime: false, stage_no: 1, max_picks: 3 })
    const expected = flagTimeline(FLAG_DIFFICULTIES.easy).pickAtMs
    expect(mine.round!.pick_ms).toBeGreaterThan(expected - 5000)
    expect(mine.round!.pick_ms).toBeLessThanOrEqual(expected)
    expect(mine.round!.elapsed_ms).toBeGreaterThanOrEqual(0)
    expect(mine.round!.elapsed_ms).toBeLessThan(5000)

    const host = await roomView(f.host, f.code)
    expect(host.round!.puzzle).toEqual(EASY)
    expect((await roomView(f.display, f.code)).round!.puzzle).toEqual(EASY)

    await expect(rpc(f.players[0].client, "party_submit_picks", { p_round_id: mine.round!.id, p_picks: ["kr"] })).resolves.toMatchObject({ ok: false, reason: "not_open" })
    await expect(rpc(f.players[0].client, "party_submit_answer", { p_round_id: mine.round!.id, p_value: 3 })).resolves.toMatchObject({ ok: false, reason: "invalid_value" })
    await expect(rpc(f.host, "party_reveal", { p_code: f.code })).rejects.toThrow("too_early")

    // 휴대폰에 국기를 안 보여 주는 방
    const g = await setup(1, { p_show_puzzle: false })
    await open(g, {})
    expect((await myView(g.players[0].client, g.code)).round!.puzzle).toEqual({ shown: null, grid: null })
  })

  test("연장전: 참가자가 아닌 사람은 고를 수 없다", async () => {
    const f = await setup(2)
    await open(f, { p_overtime: true, p_stage_no: 1, p_participants: [f.players[0].id] })
    const outsider = await myView(f.players[1].client, f.code)
    expect(outsider.in_round).toBe(false)
    await expect(rpc(f.players[1].client, "party_submit_picks", { p_round_id: outsider.round!.id, p_picks: [] })).resolves.toMatchObject({ ok: false, reason: "not_in_round" })
    const host = await roomView(f.host, f.code)
    expect(host.round_participant_count).toBe(1)
    expect(host.participants.find((p) => p.id === f.players[1].id)!.in_round).toBe(false)
  })
})

describe("고르기와 채점", () => {
  test("고르기 시간에 판을 받고, 고른 국기로 채점, 정규 라운드만 누적, 새 경기면 기록이 비워진다", async () => {
    // 정규 라운드 방과 연장전 방을 같이 열어 한 번만 기다린다
    const a = await setup(3)
    const b = await setup(2)
    await open(a, {})
    await open(b, { p_overtime: true, p_stage_no: 1, p_participants: [b.players[0].id, b.players[1].id] })
    const roundA = (await myView(a.players[0].client, a.code)).round!
    const roundB = (await myView(b.players[0].client, b.code)).round!
    await sleep(Math.max(roundA.pick_ms, roundB.pick_ms) + 800)

    // 고르기 시간: 판은 받고 외울 국기는 못 받는다
    const during = await myView(a.players[0].client, a.code)
    expect(during.round!.puzzle).toEqual({ shown: null, grid: EASY.grid })

    const [p1, p2, p3] = a.players
    const submit = (c: SupabaseClient, picks: string[]) => rpc<{ ok: boolean; reason?: string; picks?: string[] }>(c, "party_submit_picks", { p_round_id: roundA.id, p_picks: picks })
    expect(await submit(p1.client, ["us", "fr", "kr"])).toMatchObject({ ok: false, reason: "invalid_value" }) // 판에 없는 국기(외울 국기여도)
    expect(await submit(p1.client, ["us", "fr", "de", "it"])).toMatchObject({ ok: false, reason: "invalid_value" }) // 3개까지
    expect(await submit(p1.client, ["ar", "nz"])).toMatchObject({ ok: true })
    expect(await submit(p1.client, ["us", "fr", "de"])).toMatchObject({ ok: true }) // 마감 전엔 다시 낼 수 있다
    expect(await submit(p2.client, ["us", "us", "it"])).toMatchObject({ ok: true, picks: expect.arrayContaining(["us", "it"]) }) // 중복은 하나로
    expect(await submit(p3.client, [])).toMatchObject({ ok: true })

    const before = await roomView(a.host, a.code)
    expect(before.submitted_count).toBe(3)
    expect(before.participants.find((p) => p.id === p1.id)).toMatchObject({ submitted: true, picks: null, points: null })

    await rpc(a.host, "party_reveal", { p_code: a.code })
    await rpc(a.host, "party_reveal", { p_code: a.code }) // 두 번 눌러도 한 번만 채점
    const after = await roomView(a.host, a.code)
    expect(after.round!.revealed).toBe(true)
    expect(after.participants.find((p) => p.id === p1.id)).toMatchObject({ points: 3, score: 3 })
    expect(after.participants.find((p) => p.id === p2.id)).toMatchObject({ points: 1, score: 1 }) // us 맞힘, it 은 외울 국기 아님
    expect(after.participants.find((p) => p.id === p3.id)).toMatchObject({ points: 0, score: 0 })
    expect(after.history).toHaveLength(1)
    expect(after.history[0]).toMatchObject({ overtime: false, scores: { [p1.id]: 3, [p2.id]: 1, [p3.id]: 0 }, grid: EASY.grid })
    expect(await submit(p3.client, ["kr"])).toMatchObject({ ok: false, reason: "closed" })

    const mine = await myView(p1.client, a.code)
    expect(mine.round!.puzzle).toEqual(EASY) // 공개 뒤에는 모두
    expect(mine.my_answer).toMatchObject({ points: 3 })
    expect(mine.history![0].grid).toBeNull() // 참여자는 지난 판을 받지 않는다

    // 연장전 점수는 누적하지 않는다
    await rpc(b.players[0].client, "party_submit_picks", { p_round_id: roundB.id, p_picks: ["us", "fr"] })
    await rpc(b.host, "party_reveal", { p_code: b.code })
    const ot = await roomView(b.host, b.code)
    expect(ot.participants.find((p) => p.id === b.players[0].id)).toMatchObject({ points: 2, score: 0 })
    expect(ot.history[0]).toMatchObject({ overtime: true, scores: { [b.players[0].id]: 2 } })

    // 새 경기: 점수와 기록을 다시 시작
    await rpc(a.host, "party_reset_scores", { p_code: a.code })
    const reset = await roomView(a.host, a.code)
    expect(reset.room.match_no).toBe(2)
    expect(reset.history).toEqual([])
    expect(reset.participants.every((p) => p.score === 0)).toBe(true)
  }, 60000)
})
