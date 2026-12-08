import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js"
import { afterAll, describe, expect, test } from "vitest"
import { newAnonClient, rpc, setupRoom } from "./helpers"

type RoomEvent = { kind: string; round_id: string; round_number: number; status: string }

const channels: { client: SupabaseClient; channel: RealtimeChannel }[] = []

/** room:{code} 비공개 채널을 구독하고, 받은 이벤트를 쌓는 배열과 구독 결과를 돌려준다 */
async function listen(client: SupabaseClient, code: string) {
  await client.realtime.setAuth()
  const events: RoomEvent[] = []
  const channel = client.channel(`room:${code}`, { config: { private: true } })
  channel.on("broadcast", { event: "room_event" }, ({ payload }) => events.push(payload as RoomEvent))
  const status = await new Promise<string>((resolve) => {
    const timer = setTimeout(() => resolve("TIMED_OUT"), 8000)
    channel.subscribe((s) => {
      if (s === "SUBSCRIBED" || s === "CHANNEL_ERROR" || s === "TIMED_OUT" || s === "CLOSED") {
        clearTimeout(timer)
        resolve(s)
      }
    })
  })
  channels.push({ client, channel })
  return { events, status }
}

async function waitFor(check: () => boolean, ms = 5000) {
  const start = Date.now()
  while (!check() && Date.now() - start < ms) await new Promise((r) => setTimeout(r, 100))
}

afterAll(async () => {
  for (const { client, channel } of channels) await client.removeChannel(channel)
})

describe("Realtime 신호", () => {
  test("참여자는 room:{code} 를 구독해 open_round 시 kind round_opened, status open 을 받는다", async () => {
    const f = await setupRoom(1)
    const { events, status } = await listen(f.players[0].client, f.code)
    expect(status).toBe("SUBSCRIBED")
    await rpc(f.host, "open_round", { p_code: f.code })
    await waitFor(() => events.length > 0)
    expect(events[0]).toMatchObject({ kind: "round_opened", round_number: 1, status: "open" })
    expect(events[0].round_id).toMatch(/^[0-9a-f-]{36}$/)
  })

  test("payload 에 name/rank/buzzes 키가 없다", async () => {
    const f = await setupRoom(2)
    const { events } = await listen(f.players[1].client, f.code)
    await rpc(f.host, "open_round", { p_code: f.code })
    await waitFor(() => events.length > 0)
    const [buzzRow] = [await rpc<{ round: { id: string } }>(f.players[0].client, "get_my_view", { p_code: f.code })]
    await rpc(f.players[0].client, "buzz", { p_round_id: buzzRow.round.id })
    const view = await rpc<{ buzzes: { id: number }[] }>(f.host, "get_room_view", { p_code: f.code })
    await rpc(f.host, "judge", { p_buzz_id: view.buzzes[0].id, p_correct: true })
    await waitFor(() => events.length >= 2)
    expect(events.length).toBeGreaterThanOrEqual(2)
    for (const e of events) {
      // realtime.send 가 메시지 id 를 덧붙이는 것 외에는 상태 신호만 있어야 한다
      expect(Object.keys(e).filter((k) => k !== "id").sort()).toEqual(["kind", "round_id", "round_number", "status"])
    }
  })

  test("방에 참여하지 않은 uid 의 구독은 CHANNEL_ERROR 이거나 메시지를 받지 못한다", async () => {
    const f = await setupRoom(0)
    const outsider = (await newAnonClient()).client
    const { events, status } = await listen(outsider, f.code)
    await rpc(f.host, "open_round", { p_code: f.code })
    await new Promise((r) => setTimeout(r, 2000))
    expect(status === "CHANNEL_ERROR" || events.length === 0).toBe(true)
  })

  test("패널티 해제와 점수 조정은 그 참여자 토픽 room:{code}:{id} 에만 participant_updated 를 보낸다", async () => {
    const f = await setupRoom(2)
    const [a, b] = f.players
    const roomWide = await listen(b.client, f.code)
    const own = await listen(a.client, `${f.code}:${a.participantId}`)
    await rpc(f.host, "clear_penalty", { p_participant_id: a.participantId })
    await rpc(f.host, "adjust_score", { p_participant_id: a.participantId, p_delta: 1 })
    await waitFor(() => own.events.length >= 2)
    await new Promise((r) => setTimeout(r, 1000))
    expect(own.events.map((e) => e.kind)).toEqual(["participant_updated", "participant_updated"])
    expect(roomWide.events).toEqual([])
  })

  test("결과 비공개에서 오답 판정은 판정받은 사람 토픽에만 judged 를 보낸다", async () => {
    const f = await setupRoom(2)
    const [a, b] = f.players
    await rpc(f.host, "update_settings", { p_code: f.code, p_settings: { send_results_to_participants: false, penalty_enabled: true } })
    await rpc(f.host, "open_round", { p_code: f.code })
    const my = await rpc<{ round: { id: string } }>(a.client, "get_my_view", { p_code: f.code })
    await rpc(a.client, "buzz", { p_round_id: my.round.id })
    const view = await rpc<{ buzzes: { id: number }[] }>(f.host, "get_room_view", { p_code: f.code })
    const roomWide = await listen(b.client, f.code)
    const own = await listen(a.client, `${f.code}:${a.participantId}`)
    await rpc(f.host, "judge", { p_buzz_id: view.buzzes[0].id, p_correct: false })
    await waitFor(() => own.events.length >= 1)
    await new Promise((r) => setTimeout(r, 1000))
    expect(own.events.map((e) => e.kind)).toEqual(["judged"])
    expect(roomWide.events).toEqual([])
  })

  test("정답 판정은 judged 1건만 보낸다(round_closed 가 따로 오지 않음)", async () => {
    const f = await setupRoom(1)
    const { events } = await listen(f.display, f.code)
    await rpc(f.host, "open_round", { p_code: f.code })
    await waitFor(() => events.length > 0)
    const my = await rpc<{ round: { id: string } }>(f.players[0].client, "get_my_view", { p_code: f.code })
    await rpc(f.players[0].client, "buzz", { p_round_id: my.round.id })
    const view = await rpc<{ buzzes: { id: number }[] }>(f.host, "get_room_view", { p_code: f.code })
    events.length = 0
    await rpc(f.host, "judge", { p_buzz_id: view.buzzes[0].id, p_correct: true })
    await new Promise((r) => setTimeout(r, 2000))
    expect(events.map((e) => [e.kind, e.status])).toEqual([["judged", "closed"]])
  })
})
