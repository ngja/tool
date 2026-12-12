// 함께하는 게임 공용 온라인 방(party_*) RPC 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { countRectangles } from "@/lib/game/rect-count"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom, setPartyRoomHost } from "./helpers"

type Game = "cube" | "rect"
type Created = { code: string; host_secret: string; display_key: string }
type Round = {
  id: string
  number: number
  difficulty: string
  puzzle: unknown
  answer: number | null
  remaining_ms: number | null
  revealed: boolean
  closed: boolean
}
type MyView = {
  game: Game
  joined: boolean
  kicked: boolean
  round: Round | null
  my_answer: { value: number; correct: boolean | null } | null
  results: { name: string; value: number; correct: boolean }[] | null
  standings: { name: string; score: number }[] | null
  participant: { id: string; name: string; score: number } | null
}
type RoomView = {
  room: { game: Game; settings: { show_puzzle: boolean; time_limit: number } }
  round: Round | null
  participants: { id: string; name: string; score: number; submitted: boolean; answer: number | null; correct: boolean | null }[]
  submitted_count: number
}

const CUBE = { heights: [[2, 1, 0], [3, 1, 1]] } // 8개
const RECT = {
  grid: [
    [1, 2, 3],
    [4, 5, 6],
  ],
  target: 6,
}
const RECT_ANSWER = 2 // 첫 줄 [1,2,3] 과 6 한 칸

type Fixture = { code: string; created: Created; host: SupabaseClient; display: SupabaseClient; players: { client: SupabaseClient; name: string }[] }

async function setup(game: Game, n: number, settings?: { p_show_puzzle?: boolean; p_time_limit?: number }): Promise<Fixture> {
  const host = (await newAnonClient()).client
  const created = await createPartyRoom<Created>(host, game)
  if (settings) await rpc(host, "party_update_settings", { p_code: created.code, ...settings })
  const display = (await newAnonClient()).client
  await rpc(display, "party_register_display", { p_code: created.code, p_key: created.display_key })
  const players = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    const name = `P${i + 1}`
    await rpc(client, "party_join_room", { p_code: created.code, p_name: name })
    players.push({ client, name })
  }
  return { code: created.code, created, host, display, players }
}

const myView = (c: SupabaseClient, code: string) => rpc<MyView>(c, "party_get_my_view", { p_code: code })
const roomView = (c: SupabaseClient, code: string) => rpc<RoomView>(c, "party_get_room_view", { p_code: code })
const open = (f: Fixture, difficulty: string, puzzle: unknown) => rpc(f.host, "party_open_round", { p_code: f.code, p_difficulty: difficulty, p_puzzle: puzzle })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

describe("방 만들기", () => {
  test("게임마다 방을 만들고, 알 수 없는 게임은 invalid_game", async () => {
    const cube = await setup("cube", 1)
    expect(cube.code).toMatch(/^[A-HJ-NP-Z2-9]{6}$/)
    expect((await myView(cube.players[0].client, cube.code)).game).toBe("cube")
    const rect = await setup("rect", 0)
    const view = await roomView(rect.host, rect.code)
    expect(view.room).toMatchObject({ game: "rect", settings: { show_puzzle: true, time_limit: 60 } })
    const host = (await newAnonClient()).client
    await expect(rpc(host, "party_create_room", { p_game: "chess" })).rejects.toThrow("invalid_game")
  })

  test("같은 이름은 name_taken, 참여자는 get_room_view 를 볼 수 없다", async () => {
    const f = await setup("rect", 1)
    const other = (await newAnonClient()).client
    await expect(rpc(other, "party_join_room", { p_code: f.code, p_name: "P1" })).rejects.toThrow("name_taken")
    await expect(roomView(f.players[0].client, f.code)).rejects.toThrow("not_host")
  })
})

describe("문제 검사와 정답 계산", () => {
  test("큐브 세기: heights 합계, 최상 허용, 잘못된 문제는 invalid_puzzle", async () => {
    const f = await setup("cube", 0)
    await expect(open(f, "easy", RECT)).rejects.toThrow("invalid_puzzle")
    await expect(open(f, "easy", { heights: [[0]] })).rejects.toThrow("invalid_puzzle")
    await expect(open(f, "insane", CUBE)).rejects.toThrow("invalid_puzzle")
    await open(f, "expert", CUBE)
    await rpc(f.host, "party_reveal", { p_code: f.code })
    expect((await roomView(f.host, f.code)).round).toMatchObject({ difficulty: "expert", answer: 8, puzzle: CUBE })
  })

  test("네모세기: 서버가 센 직사각형 수가 클라이언트 계산과 같다", async () => {
    const f = await setup("rect", 0)
    for (const bad of [
      CUBE,
      { grid: [[1, 2]], target: 3 }, // 1줄
      { grid: [[1, 2], [3]], target: 3 },
      { grid: [[1, 10], [1, 1]], target: 3 },
      { grid: [[1, 2], [3, 4]], target: 0 },
      { grid: [[1, 2], [3, 4]], target: 2.5 },
      { grid: [[null, null], [null, null]], target: 3 }, // 칸이 하나도 없다
      { grid: [[1, "2"], [3, 4]], target: 3 },
    ]) {
      await expect(open(f, "easy", bad)).rejects.toThrow("invalid_puzzle")
    }
    await expect(open(f, "expert", RECT)).rejects.toThrow("invalid_puzzle") // 네모세기에는 최상이 없다

    const cases = [
      RECT,
      { grid: [[1, 1, 1], [1, 1, 1]], target: 2 },
      { grid: [[3, 1, 4, 1, 5, 9], [2, 6, 5, 3, 5, 8], [9, 7, 9, 3, 2, 3], [8, 4, 6, 2, 6, 4], [3, 3, 8, 3, 2, 7]], target: 15 },
      // 빈칸(0)이 있는 판: 빈칸은 0으로 쳐서 직사각형에 넣을 수 있다
      { grid: [[0, 0, 4, 4], [0, 0, 1, 1], [2, 2, 2, 2], [4, 1, 0, 0]], target: 8 },
      // 판 밖(null)이 있는 판: 도넛, ㄱ 자, 十 자
      { grid: [[1, 1, 1], [1, null, 1], [1, 1, 1]], target: 3 },
      { grid: [[2, 3, null, null], [1, 4, null, null], [5, 2, 3, 1], [4, 1, 2, 6]], target: 5 },
      { grid: [[null, 4, 2, null], [3, 1, 5, 2], [6, 2, 1, 4], [null, 3, 3, null]], target: 6 },
    ]
    for (const puzzle of cases) {
      await open(f, "hard", puzzle)
      await rpc(f.host, "party_reveal", { p_code: f.code })
      expect((await roomView(f.host, f.code)).round!.answer).toBe(countRectangles(puzzle.grid, puzzle.target))
    }
    expect(countRectangles(RECT.grid, RECT.target)).toBe(RECT_ANSWER)
  })
})

describe("답 제출과 공개", () => {
  test("제출·수정·채점·점수, 공개 전에는 정답과 남의 답을 숨긴다", async () => {
    const f = await setup("rect", 3)
    await open(f, "easy", RECT)
    const [a, b] = f.players
    const before = await myView(a.client, f.code)
    expect(before.round).toMatchObject({ puzzle: RECT, answer: null, revealed: false })
    const roundId = before.round!.id

    await expect(rpc(a.client, "party_submit_answer", { p_round_id: roundId, p_value: 99 })).resolves.toEqual({ ok: true, value: 99 })
    await rpc(a.client, "party_submit_answer", { p_round_id: roundId, p_value: RECT_ANSWER })
    await rpc(b.client, "party_submit_answer", { p_round_id: roundId, p_value: RECT_ANSWER + 2 })
    await expect(rpc(b.client, "party_submit_answer", { p_round_id: roundId, p_value: -1 })).resolves.toMatchObject({ ok: false, reason: "invalid_value" })

    const host = await roomView(f.host, f.code)
    expect(host.submitted_count).toBe(2)
    expect(host.round!.answer).toBeNull()
    expect(host.participants.find((p) => p.name === "P1")).toMatchObject({ submitted: true, answer: null })

    await expect(rpc(a.client, "party_reveal", { p_code: f.code })).rejects.toThrow("not_host") // 마감 전엔 진행자만
    await rpc(f.host, "party_reveal", { p_code: f.code })
    await rpc(f.host, "party_reveal", { p_code: f.code }) // 두 번 눌러도 점수는 한 번만

    const after = await roomView(f.host, f.code)
    expect(after.round).toMatchObject({ revealed: true, answer: RECT_ANSWER, closed: true })
    expect(after.participants.find((p) => p.name === "P1")).toMatchObject({ answer: RECT_ANSWER, correct: true, score: 1 })
    expect(after.participants.find((p) => p.name === "P2")).toMatchObject({ correct: false, score: 0 })
    expect(after.participants.find((p) => p.name === "P3")).toMatchObject({ submitted: false, answer: null })

    const mine = await myView(a.client, f.code)
    expect(mine.my_answer).toMatchObject({ value: RECT_ANSWER, correct: true, points: 1 })
    expect(mine.results!.map((r) => r.name)).toEqual(["P1", "P2"])
    expect(mine.standings![0]).toMatchObject({ name: "P1", score: 1 })
    await expect(rpc(b.client, "party_submit_answer", { p_round_id: roundId, p_value: RECT_ANSWER })).resolves.toMatchObject({ ok: false, reason: "closed" })
  })

  test("새 문제를 내면 이전 문제에는 답을 낼 수 없다", async () => {
    const f = await setup("cube", 1)
    await open(f, "easy", CUBE)
    const first = (await myView(f.players[0].client, f.code)).round!.id
    await open(f, "normal", { heights: [[4]] })
    expect((await myView(f.players[0].client, f.code)).round).toMatchObject({ number: 2, difficulty: "normal" })
    await expect(rpc(f.players[0].client, "party_submit_answer", { p_round_id: first, p_value: 8 })).resolves.toMatchObject({ ok: false, reason: "not_current_round" })
  })
})

describe("방 설정", () => {
  test("show_puzzle 을 끄면 공개 전까지 참여자에게 문제를 주지 않는다(전광판은 받는다)", async () => {
    const f = await setup("rect", 1, { p_show_puzzle: false, p_time_limit: 0 })
    await open(f, "easy", RECT)
    expect((await myView(f.players[0].client, f.code)).round).toMatchObject({ puzzle: null, answer: null, remaining_ms: null })
    expect((await roomView(f.display, f.code)).round!.puzzle).toEqual(RECT)
    await rpc(f.host, "party_reveal", { p_code: f.code })
    expect((await myView(f.players[0].client, f.code)).round).toMatchObject({ puzzle: RECT, answer: RECT_ANSWER })
  })

  test("제한 시간이 지나면 제출이 막히고, 참여자도 공개를 요청할 수 있다", async () => {
    const f = await setup("cube", 1, { p_time_limit: 2 })
    await open(f, "easy", CUBE)
    const roundId = (await myView(f.players[0].client, f.code)).round!.id
    await sleep(2500)
    await expect(rpc(f.players[0].client, "party_submit_answer", { p_round_id: roundId, p_value: 8 })).resolves.toMatchObject({ ok: false, reason: "closed" })
    await rpc(f.players[0].client, "party_reveal", { p_code: f.code })
    expect((await roomView(f.host, f.code)).round).toMatchObject({ revealed: true, answer: 8 })
  })

  test("잘못된 제한 시간은 invalid_settings, 진행자가 아니면 not_host", async () => {
    const f = await setup("rect", 1)
    await expect(rpc(f.host, "party_update_settings", { p_code: f.code, p_time_limit: 999 })).rejects.toThrow("invalid_settings")
    await expect(rpc(f.players[0].client, "party_update_settings", { p_code: f.code, p_show_puzzle: false })).rejects.toThrow("not_host")
  })
})

describe("진행자 권한과 관리", () => {
  test("claim_host 로 진행자가 넘어가고, 점수 초기화·내보내기", async () => {
    const f = await setup("rect", 1)
    const next = (await newAnonClient()).client
    await expect(rpc(next, "party_claim_host", { p_code: f.code, p_secret: "wrong" })).rejects.toThrow("invalid_secret")
    await rpc(next, "party_claim_host", { p_code: f.code, p_secret: f.created.host_secret })
    setPartyRoomHost(f.code, next)
    await expect(roomView(f.host, f.code)).rejects.toThrow("not_host")

    await rpc(next, "party_open_round", { p_code: f.code, p_difficulty: "easy", p_puzzle: RECT })
    const roundId = (await myView(f.players[0].client, f.code)).round!.id
    await rpc(f.players[0].client, "party_submit_answer", { p_round_id: roundId, p_value: RECT_ANSWER })
    await rpc(next, "party_reveal", { p_code: f.code })
    expect((await myView(f.players[0].client, f.code)).participant!.score).toBe(1)
    await rpc(next, "party_reset_scores", { p_code: f.code })
    expect((await myView(f.players[0].client, f.code)).participant!.score).toBe(0)

    const pid = (await myView(f.players[0].client, f.code)).participant!.id
    await rpc(next, "party_kick", { p_participant_id: pid })
    expect(await myView(f.players[0].client, f.code)).toMatchObject({ kicked: true, joined: false, round: null })
    await expect(rpc(f.players[0].client, "party_join_room", { p_code: f.code, p_name: "again" })).rejects.toThrow("kicked")
  })
})
