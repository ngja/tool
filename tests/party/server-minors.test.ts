// 서버 쪽 작은 문제 수정(마이그레이션 0018) 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom } from "./helpers"

type Created = { code: string }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function room(game: string, n: number) {
  const host = (await newAnonClient()).client
  const created = await createPartyRoom<Created>(host, game)
  const players: SupabaseClient[] = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    await rpc(client, "party_join_room", { p_code: created.code, p_name: `M${i + 1}` })
    players.push(client)
  }
  return { code: created.code, host, players }
}

const BOARD = ["Ah", "Ad", "Kh", "Kd", "2c", "3c", "4d", "6h", "8s", "Td", "Js", "5h", "7c", "9d", "Qh", "Jd"]
const SHARED = ["As", "Ks", "7d"]

describe("서버 작은 문제", () => {
  test("큐브 방 문제에 board 키가 섞여 있어도 큐브로 채점한다(게임 종류로 구별)", async () => {
    const f = await room("cube", 2)
    const puzzle = { heights: [[2, 1, 0], [3, 1, 1]], board: BOARD } // 정답 8
    await rpc(f.host, "party_open_round", { p_code: f.code, p_difficulty: "easy", p_puzzle: puzzle })
    const roundId = (await rpc<{ round: { id: string } }>(f.host, "party_get_room_view", { p_code: f.code })).round.id
    await rpc(f.players[0], "party_submit_answer", { p_round_id: roundId, p_value: 8 })
    await rpc(f.players[1], "party_submit_answer", { p_round_id: roundId, p_value: 7 })
    await rpc(f.host, "party_reveal", { p_code: f.code })
    const view = await rpc<{ participants: { name: string; correct: boolean | null; score: number }[] }>(f.host, "party_get_room_view", { p_code: f.code })
    const by = (n: string) => view.participants.find((p) => p.name === n)!
    expect(by("M1")).toMatchObject({ correct: true, score: 1 })
    expect(by("M2")).toMatchObject({ correct: false, score: 0 })
  })

  test("기억 포커 휴대폰은 안내 5초 동안엔 16장을 받지 않고, 외우기가 시작되면 받는다", async () => {
    const f = await room("poker", 1)
    await rpc(f.host, "party_open_poker_round", { p_code: f.code, p_board: BOARD, p_shared: SHARED })
    const early = await rpc<{ round: { puzzle: { board: string[] | null; shared: string[] | null }; elapsed_ms: number } }>(f.players[0], "party_get_my_view", { p_code: f.code })
    expect(early.round.elapsed_ms).toBeLessThan(4000)
    expect(early.round.puzzle).toEqual({ board: null, shared: null })
    await sleep(5000 - early.round.elapsed_ms + 600)
    const memo = await rpc<{ round: { puzzle: { board: string[] | null; shared: string[] | null } } }>(f.players[0], "party_get_my_view", { p_code: f.code })
    expect(memo.round.puzzle).toEqual({ board: BOARD, shared: null })
  }, 20000)
})
