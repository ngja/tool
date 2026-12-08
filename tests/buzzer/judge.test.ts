import { describe, expect, test } from "vitest"
import { currentRoundId, newAnonClient, rpc, setupRoom, type Player, type RoomFixture } from "./helpers"

type BuzzResult = { ok: boolean; reason?: string; rank?: number | null; delta_ms?: number | null; penalty_remaining_ms?: number }
type RoomView = {
  round: { id: string; status: string; current_turn_participant_id: string | null; winner_participant_id: string | null }
  buzzes: { id: number; participant_id: string; rank: number; result: string | null }[]
  participants: { id: string; score: number; penalty_remaining_ms: number }[]
}
type MyView = {
  joined: boolean
  kicked: boolean
  my_buzz: { rank: number | null; delta_ms: number | null; result: string | null } | null
  is_my_turn: boolean
  penalty_remaining_ms: number
  results: { winner_name: string | null; buzzes: { name: string; rank: number }[] } | null
}

const view = (f: RoomFixture) => rpc<RoomView>(f.host, "get_room_view", { p_code: f.code })
const myView = (f: RoomFixture, p: Player) => rpc<MyView>(p.client, "get_my_view", { p_code: f.code })
const settings = (f: RoomFixture, s: object) => rpc(f.host, "update_settings", { p_code: f.code, p_settings: s })
const judge = (f: RoomFixture, buzzId: number, correct: boolean) =>
  rpc(f.host, "judge", { p_buzz_id: buzzId, p_correct: correct })
const scoreOf = (v: RoomView, p: Player) => v.participants.find((x) => x.id === p.participantId)!.score

/** 라운드를 열고 players 순서대로 누른 뒤 부저 id 목록을 돌려준다 */
async function openAndBuzz(f: RoomFixture, players: Player[]): Promise<number[]> {
  await rpc(f.host, "open_round", { p_code: f.code })
  const roundId = await currentRoundId(players[0], f.code)
  for (const p of players) await rpc<BuzzResult>(p.client, "buzz", { p_round_id: roundId })
  return (await view(f)).buzzes.map((b) => b.id)
}

async function nextOpenRound(f: RoomFixture): Promise<string> {
  await rpc(f.host, "next_round", { p_code: f.code })
  await rpc(f.host, "open_round", { p_code: f.code })
  return currentRoundId(f.players[0], f.code)
}

describe("판정과 점수", () => {
  test("정답: 점수 +1, winner 기록, status closed, 이후 buzz 는 not_open", async () => {
    const f = await setupRoom(2)
    const [first] = await openAndBuzz(f, [f.players[0]])
    await judge(f, first, true)
    const v = await view(f)
    expect(scoreOf(v, f.players[0])).toBe(1)
    expect(v.round).toMatchObject({ status: "closed", winner_participant_id: f.players[0].participantId, current_turn_participant_id: null })
    const late = await rpc<BuzzResult>(f.players[1].client, "buzz", { p_round_id: v.round.id })
    expect(late).toEqual({ ok: false, reason: "not_open" })
    // 이미 판정된 부저를 다시 판정해도 바뀌지 않는다
    await judge(f, first, true)
    expect(scoreOf(await view(f), f.players[0])).toBe(1)
  })

  test("scoring_enabled=false 면 정답이어도 점수 불변", async () => {
    const f = await setupRoom(1)
    await settings(f, { scoring_enabled: false })
    const [first] = await openAndBuzz(f, [f.players[0]])
    await judge(f, first, true)
    expect(scoreOf(await view(f), f.players[0])).toBe(0)
  })

  test("오답 + pass_on_wrong: 차례가 2등에게, 2등도 오답이면 3등에게, 모두 오답이면 current_turn null 이고 winner null", async () => {
    const f = await setupRoom(3)
    const [b1, b2, b3] = await openAndBuzz(f, f.players)
    await judge(f, b1, false)
    expect((await view(f)).round.current_turn_participant_id).toBe(f.players[1].participantId)
    await judge(f, b2, false)
    expect((await view(f)).round.current_turn_participant_id).toBe(f.players[2].participantId)
    await judge(f, b3, false)
    const v = await view(f)
    expect(v.round.current_turn_participant_id).toBeNull()
    expect(v.round.winner_participant_id).toBeNull()
    expect(v.buzzes.map((b) => b.result)).toEqual(["wrong", "wrong", "wrong"])
  })

  test("오답 + pass_on_wrong=false: current_turn null", async () => {
    const f = await setupRoom(2)
    await settings(f, { pass_on_wrong: false })
    const [b1] = await openAndBuzz(f, f.players)
    await judge(f, b1, false)
    expect((await view(f)).round.current_turn_participant_id).toBeNull()
  })
})

describe("오답 패널티", () => {
  test("penalty_enabled, penalty_seconds=5: 오답자는 next_round+open_round 직후 buzz 시 reason penalty, penalty_remaining_ms 는 1..5000", async () => {
    const f = await setupRoom(1)
    await settings(f, { penalty_enabled: true, penalty_seconds: 5 })
    const [b1] = await openAndBuzz(f, f.players)
    await judge(f, b1, false)
    const roundId = await nextOpenRound(f)
    const res = await rpc<BuzzResult>(f.players[0].client, "buzz", { p_round_id: roundId })
    expect(res.ok).toBe(false)
    expect(res.reason).toBe("penalty")
    expect(res.penalty_remaining_ms).toBeGreaterThanOrEqual(1)
    expect(res.penalty_remaining_ms).toBeLessThanOrEqual(5000)
  })

  test("패널티 6초 경과 후 다음 라운드에서는 buzz 성공", async () => {
    const f = await setupRoom(1)
    await settings(f, { penalty_enabled: true, penalty_seconds: 5 })
    const [b1] = await openAndBuzz(f, f.players)
    await judge(f, b1, false)
    await new Promise((r) => setTimeout(r, 6000))
    const roundId = await nextOpenRound(f)
    expect(await rpc<BuzzResult>(f.players[0].client, "buzz", { p_round_id: roundId })).toMatchObject({ ok: true })
  })

  test("clear_penalty 후 즉시 buzz 가능", async () => {
    const f = await setupRoom(1)
    await settings(f, { penalty_enabled: true, penalty_seconds: 300 })
    const [b1] = await openAndBuzz(f, f.players)
    await judge(f, b1, false)
    expect((await view(f)).participants[0].penalty_remaining_ms).toBeGreaterThan(0)
    await rpc(f.host, "clear_penalty", { p_participant_id: f.players[0].participantId })
    const roundId = await nextOpenRound(f)
    expect(await rpc<BuzzResult>(f.players[0].client, "buzz", { p_round_id: roundId })).toMatchObject({ ok: true })
  })

  test("get_my_view.penalty_remaining_ms 는 send_results=false 여도 값이 있다", async () => {
    const f = await setupRoom(1)
    await settings(f, { penalty_enabled: true, penalty_seconds: 60, send_results_to_participants: false })
    const [b1] = await openAndBuzz(f, f.players)
    await judge(f, b1, false)
    const my = await myView(f, f.players[0])
    expect(my.penalty_remaining_ms).toBeGreaterThan(50000)
    expect(my.my_buzz).toEqual({ rank: null, delta_ms: null, result: null })
  })
})

describe("결과 공개 설정", () => {
  test("send_results=false 면 buzz 반환 rank/delta_ms 가 null, get_my_view.results 는 null, is_my_turn 은 false", async () => {
    const f = await setupRoom(1)
    await settings(f, { send_results_to_participants: false })
    await rpc(f.host, "open_round", { p_code: f.code })
    const roundId = await currentRoundId(f.players[0], f.code)
    expect(await rpc<BuzzResult>(f.players[0].client, "buzz", { p_round_id: roundId })).toEqual({ ok: true, rank: null, delta_ms: null })
    const my = await myView(f, f.players[0])
    expect(my.results).toBeNull()
    expect(my.is_my_turn).toBe(false)
  })

  test("display_mode=first_only, send_results=true 면 get_my_view.results.buzzes 는 1건", async () => {
    const f = await setupRoom(3)
    await settings(f, { display_mode: "first_only" })
    await openAndBuzz(f, f.players)
    const my = await myView(f, f.players[2])
    expect(my.results?.buzzes).toEqual([{ name: "P1", rank: 1, result: null }])
    expect(my.my_buzz?.rank).toBe(3)
  })
})

describe("설정, 인원, 내보내기, 권한", () => {
  test("update_settings: penalty_seconds 4 와 301 은 invalid_settings, max_participants 가 app_config(50) 초과면 invalid_settings", async () => {
    const f = await setupRoom(0)
    await expect(settings(f, { penalty_seconds: 4 })).rejects.toThrow("invalid_settings")
    await expect(settings(f, { penalty_seconds: 301 })).rejects.toThrow("invalid_settings")
    await expect(settings(f, { max_participants: 51 })).rejects.toThrow("invalid_settings")
    await expect(settings(f, { display_mode: "everything" })).rejects.toThrow("invalid_settings")
    await expect(settings(f, { unknown_key: true })).rejects.toThrow("invalid_settings")
    await expect(settings(f, { penalty_seconds: 300, max_participants: 50 })).resolves.not.toThrow()
  })

  test("max_participants=2 로 낮춘 뒤 세 번째 join_room 은 room_full", async () => {
    const f = await setupRoom(2)
    await settings(f, { max_participants: 2 })
    const third = (await newAnonClient()).client
    await expect(rpc(third, "join_room", { p_code: f.code, p_name: "셋째" })).rejects.toThrow("room_full")
  })

  test("kick: 내보낸 uid 의 join_room 은 kicked, buzz 는 kicked", async () => {
    const f = await setupRoom(2)
    const [b1] = await openAndBuzz(f, [f.players[0]])
    expect(b1).toBeGreaterThan(0)
    await rpc(f.host, "kick", { p_participant_id: f.players[0].participantId })
    await expect(rpc(f.players[0].client, "join_room", { p_code: f.code, p_name: "다시" })).rejects.toThrow("kicked")
    const roundId = await currentRoundId(f.players[1], f.code)
    await expect(rpc(f.players[0].client, "buzz", { p_round_id: roundId })).rejects.toThrow("kicked")
    const v = await view(f)
    expect(v.participants.map((p) => p.id)).toEqual([f.players[1].participantId])
    expect(v.round.current_turn_participant_id).toBeNull()
    expect((await myView(f, f.players[0])).kicked).toBe(true)
  })

  test("참여자가 judge/adjust_score/update_settings/kick/clear_penalty 를 호출하면 not_host", async () => {
    const f = await setupRoom(1)
    const [b1] = await openAndBuzz(f, f.players)
    const p = f.players[0]
    await expect(rpc(p.client, "judge", { p_buzz_id: b1, p_correct: true })).rejects.toThrow("not_host")
    await expect(rpc(p.client, "adjust_score", { p_participant_id: p.participantId, p_delta: 5 })).rejects.toThrow("not_host")
    await expect(rpc(p.client, "update_settings", { p_code: f.code, p_settings: { scoring_enabled: false } })).rejects.toThrow("not_host")
    await expect(rpc(p.client, "kick", { p_participant_id: p.participantId })).rejects.toThrow("not_host")
    await expect(rpc(p.client, "clear_penalty", { p_participant_id: p.participantId })).rejects.toThrow("not_host")
  })

  test("adjust_score: 진행자는 점수를 더하고 뺄 수 있다", async () => {
    const f = await setupRoom(1)
    await rpc(f.host, "adjust_score", { p_participant_id: f.players[0].participantId, p_delta: 3 })
    await rpc(f.host, "adjust_score", { p_participant_id: f.players[0].participantId, p_delta: -1 })
    expect(scoreOf(await view(f), f.players[0])).toBe(2)
  })
})
