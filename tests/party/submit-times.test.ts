// 진행자·전광판 제출 기록(first_ms / last_ms / edits) 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다.
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom } from "./helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Participant = {
  id: string
  name: string
  answer: number | null
  correct: boolean | null
  picks: string[] | null
  points: number | null
  first_ms: number | null
  last_ms: number | null
  edits: number
}
type RoomView = { round: { id: string } | null; participants: Participant[] }

const RECT = {
  grid: [
    [1, 2, 3],
    [4, 5, 6],
  ],
  target: 6,
}
const RECT_ANSWER = 2

const roomView = (c: SupabaseClient, code: string) => rpc<RoomView>(c, "party_get_room_view", { p_code: code })
const answer = (c: SupabaseClient, roundId: string, value: number) => rpc(c, "party_submit_answer", { p_round_id: roundId, p_value: value })
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const times = (p: Participant) => ({ first_ms: p.first_ms, last_ms: p.last_ms, edits: p.edits })

describe("제출 기록", () => {
  test("처음·마지막 시각과 고친 횟수, 같은 답 재제출과 공개는 기록을 바꾸지 않는다", async () => {
    const host = (await newAnonClient()).client
    const created = await createPartyRoom<Created>(host, "rect")
    const code = created.code
    const display = (await newAnonClient()).client
    await rpc(display, "party_register_display", { p_code: code, p_key: created.display_key })
    const players: { client: SupabaseClient; name: string }[] = []
    for (const name of ["T1", "T2", "T3"]) {
      const { client } = await newAnonClient()
      await rpc(client, "party_join_room", { p_code: code, p_name: name })
      players.push({ client, name })
    }
    const [p1, p2] = players

    await rpc(host, "party_open_round", { p_code: code, p_difficulty: "easy", p_puzzle: RECT })
    const roundId = (await roomView(host, code)).round!.id
    await answer(p1.client, roundId, 5)
    await sleep(400)
    await answer(p2.client, roundId, RECT_ANSWER)
    await sleep(400)
    await answer(p2.client, roundId, RECT_ANSWER) // 같은 답 다시
    await answer(p1.client, roundId, RECT_ANSWER) // 고침

    const before = await roomView(host, code)
    const by = (v: RoomView, name: string) => v.participants.find((p) => p.name === name)!
    const a = by(before, "T1")
    const b = by(before, "T2")
    const c = by(before, "T3")
    expect(a.first_ms).toBeGreaterThanOrEqual(0)
    expect(a.last_ms!).toBeGreaterThan(a.first_ms!)
    expect(a.edits).toBe(1)
    expect(b.first_ms!).toBeGreaterThan(a.first_ms!)
    expect(b.edits).toBe(0)
    expect(b.last_ms).toBe(b.first_ms)
    expect(times(c)).toEqual({ first_ms: null, last_ms: null, edits: 0 })
    for (const p of before.participants) expect({ answer: p.answer, correct: p.correct, picks: p.picks, points: p.points }).toEqual({ answer: null, correct: null, picks: null, points: null })

    const shown = await roomView(display, code)
    for (const name of ["T1", "T2", "T3"]) expect(times(by(shown, name))).toEqual(times(by(before, name)))

    await rpc(host, "party_reveal", { p_code: code })
    const after = await roomView(host, code)
    for (const name of ["T1", "T2"]) {
      expect(times(by(after, name))).toEqual(times(by(before, name)))
      expect(by(after, name).correct).toBe(true)
    }
  })
})
