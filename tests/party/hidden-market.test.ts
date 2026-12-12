// 숨은 규칙 거래소(게임 stock) 통합 테스트. 원격 Supabase 에 실제 익명 사용자와 방을 만든다(방은 끝나면 닫힌다).
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom } from "./helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Fx = { code: string; host: SupabaseClient; display: SupabaseClient; players: SupabaseClient[] }
type TradeRes = { ok: boolean; reason?: string; cash?: number; holdings?: number[]; cost?: number[]; cooldown_ms: number }
type SecretRes = { ok: boolean; reason?: string }
type Board = {
  status: string
  round: number
  closed: boolean
  stage: number
  companies: string[] | null
  rule_texts: unknown
  history: { round: number; prices: (number | null)[] }[]
  stats: { round: number; buy: (number | null)[]; sell: (number | null)[]; hold: (number | null)[] }[]
  hidden: boolean[]
  standings: { id: string; name: string; rank: number; assets: number | null; prev_rank: number | null }[]
  final: boolean
}
type BoardView = { changed: true; version: number; board: Board }
type MyView = {
  joined: boolean
  participant: { id: string; name: string } | null
  board: Board | null
  me: { cash: number; holdings: number[]; cost: number[]; assets: number | null; rank: number | null; secret: { round: number; stock: number } | null } | null
}
type HostView = BoardView & { host: { rules: unknown; prices: { round: number; prices: number[] }[]; live: { buy: number[]; sell: number[] } } }
type SettleInput = { round: number; prev: number[]; prices: number[]; buy: number[]; sell: number[]; hold: number[]; hidden_next: boolean[] }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const N = 8
const flat = (p: number) => Array(N).fill(p)
/** 앞쪽 값만 주고 나머지는 0 인 종목 수 길이 배열 */
const arr = (...head: number[]) => [...head, ...Array(N - head.length).fill(0)]
const COMPANIES = ["가람상사", "나래통신", "다솜식품", "라온건설", "마루제약", "바다해운", "사랑전자", "아라로봇"]
const RULES = Array.from({ length: N }, () => ({ kind: "priceBand", level: 15000, downPct: 10, upPct: 5 }))
// 단계 1 글에만 표식 ZZMARK
const RULE_TEXTS = [0, 1, 2, 3, 4].map((s) => COMPANIES.map((_, i) => (s >= 1 && i === 0 ? [{ t: "ZZMARK" }] : [{ t: "", k: s === 0 && i === 0 ? "next" : "hidden" }])))

async function room(n: number): Promise<Fx> {
  const host = (await newAnonClient()).client
  const created = await createPartyRoom<Created>(host, "stock")
  const display = (await newAnonClient()).client
  await rpc(display, "party_register_display", { p_code: created.code, p_key: created.display_key })
  const players: SupabaseClient[] = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    await rpc(client, "party_join_room", { p_code: created.code, p_name: `S${i + 1}` })
    players.push(client)
  }
  return { code: created.code, host, display, players }
}

async function start(f: Fx, rounds = 8) {
  await rpc(f.host, "stock_configure", { p_code: f.code, p_rounds: rounds, p_round_secs: 60 })
  await rpc(f.host, "stock_start", { p_code: f.code, p_companies: COMPANIES, p_rules: RULES, p_rule_texts: RULE_TEXTS })
}

const close = (f: Fx, round: number) => rpc(f.host, "stock_close_round", { p_code: f.code, p_round: round })
async function settle(f: Fx, round: number, prices: number[]) {
  await close(f, round)
  await rpc(f.host, "stock_settle_round", { p_code: f.code, p_round: round, p_prices: prices })
}
const trade = (c: SupabaseClient, code: string, stock: number, qty: number) => rpc<TradeRes>(c, "stock_trade", { p_code: code, p_stock: stock, p_qty: qty })
const secret = (c: SupabaseClient, code: string, stock: number) => rpc<SecretRes>(c, "stock_use_secret", { p_code: code, p_stock: stock })
const my = (c: SupabaseClient, code: string) => rpc<MyView>(c, "stock_get_my_view", { p_code: code })
const board = async (f: Fx) => (await rpc<BoardView>(f.display, "stock_get_board_view", { p_code: f.code })).board
const hostView = (f: Fx) => rpc<HostView>(f.host, "stock_get_host_view", { p_code: f.code })
const input = (f: Fx, round: number) => rpc<SettleInput>(f.host, "stock_get_settle_input", { p_code: f.code, p_round: round })
const priceAt = (b: Board, round: number) => b.history.find((h) => h.round === round)!.prices

describe("숨은 규칙 거래소", () => {
  test("시작 뒤 새 참여는 거부, 재접속은 된다", async () => {
    const f = await room(1)
    expect((await my(f.players[0], f.code)).board!.status).toBe("lobby")
    await start(f)
    const late = (await newAnonClient()).client
    await expect(rpc(late, "party_join_room", { p_code: f.code, p_name: "늦음" })).rejects.toThrow("game_started")
    await expect(rpc(f.players[0], "party_join_room", { p_code: f.code, p_name: "S1" })).resolves.toBeTruthy()
    await expect(rpc(f.host, "stock_configure", { p_code: f.code, p_rounds: 12, p_round_secs: 60 })).rejects.toThrow("game_started")
  })

  test("거래: 현금·보유·간격 검사(실패한 거래는 간격에 안 친다)", async () => {
    const f = await room(1)
    await start(f)
    const p = f.players[0]
    expect(await trade(p, f.code, 0, 1)).toMatchObject({ ok: true, cash: 90000, holdings: arr(1), cooldown_ms: 2000 })
    expect(await trade(p, f.code, 0, 1)).toMatchObject({ ok: false, reason: "too_soon" })
    await sleep(2100)
    expect(await trade(p, f.code, 0, 100)).toMatchObject({ ok: false, reason: "no_cash" })
    expect(await trade(p, f.code, 1, 1)).toMatchObject({ ok: true, cash: 80000, holdings: arr(1, 1) })
    await sleep(2100)
    expect(await trade(p, f.code, 0, -5)).toMatchObject({ ok: false, reason: "no_shares" })
    expect(await trade(p, f.code, 9, 1)).toMatchObject({ ok: false, reason: "invalid" })
    expect(await trade(p, f.code, 0, -1)).toMatchObject({ ok: true, cash: 90000, holdings: arr(0, 1) })
    const me = (await my(p, f.code)).me!
    expect(me).toMatchObject({ cash: 90000, holdings: arr(0, 1) })
  }, 30000)

  test("사고팔기 반복은 매수·매도량에 모두 잡힌다", async () => {
    const f = await room(1)
    await start(f)
    await trade(f.players[0], f.code, 0, 3)
    await sleep(2100)
    await trade(f.players[0], f.code, 0, -3)
    expect((await hostView(f)).host.live).toMatchObject({ buy: arr(3), sell: arr(3) })
    await close(f, 1)
    expect(await input(f, 1)).toMatchObject({ round: 1, prev: flat(10000), prices: flat(10000), buy: arr(3), sell: arr(3), hold: flat(0) })
  }, 20000)

  test("마감 전 정산·입력 요청은 too_early, 마감 뒤 거래는 closed", async () => {
    const f = await room(1)
    await start(f)
    await expect(input(f, 1)).rejects.toThrow("too_early")
    await expect(rpc(f.host, "stock_settle_round", { p_code: f.code, p_round: 1, p_prices: flat(11000) })).rejects.toThrow("too_early")
    await close(f, 1)
    expect((await board(f)).closed).toBe(true)
    expect(await trade(f.players[0], f.code, 0, 1)).toMatchObject({ ok: false, reason: "closed" })
  })

  test("같은 라운드 정산은 한 번만", async () => {
    const f = await room(1)
    await start(f)
    await settle(f, 1, flat(11000))
    await rpc(f.host, "stock_settle_round", { p_code: f.code, p_round: 1, p_prices: flat(9000) })
    const b = await board(f)
    expect(b.round).toBe(2)
    expect(priceAt(b, 2)).toEqual(flat(11000))
    // 가격 검사는 마감 뒤에야 닿는다(마감 전이면 too_early 가 먼저)
    await close(f, 2)
    await expect(rpc(f.host, "stock_settle_round", { p_code: f.code, p_round: 2, p_prices: [1, 2, 3] })).rejects.toThrow("invalid_puzzle")
  })

  test("숨은 정보는 응답에 없다(규칙 원본, 아직 안 열린 단계 글)", async () => {
    const f = await room(1)
    await start(f) // 8라운드: 단계 1 은 2라운드에 열린다
    const mine = JSON.stringify(await my(f.players[0], f.code))
    const shown = JSON.stringify(await rpc(f.display, "stock_get_board_view", { p_code: f.code }))
    for (const text of [mine, shown]) {
      expect(text).not.toContain("ZZMARK")
      expect(text).not.toContain('"rules"')
      expect(text).not.toContain("priceBand")
    }
    expect((await hostView(f)).host.rules).toEqual(RULES)
    await settle(f, 1, flat(10000))
    const after = await my(f.players[0], f.code)
    expect(after.board!.stage).toBe(1)
    expect(JSON.stringify(after)).toContain("ZZMARK")
  })

  test("시크릿: 두 라운드 가리고, 가려진 기록은 끝날 때까지 가린다", async () => {
    const f = await room(2)
    await start(f)
    expect(await secret(f.players[0], f.code, 2)).toEqual({ ok: true })
    expect(await secret(f.players[0], f.code, 3)).toMatchObject({ ok: false, reason: "used" })
    await settle(f, 1, flat(11000))

    for (const round of [2, 3]) {
      const b = await board(f)
      expect(b.round).toBe(round)
      expect(b.hidden).toEqual(flat(0).map((_, i) => i === 2))
      expect(priceAt(b, round)[2]).toBeNull()
      expect(priceAt(b, round)[0]).not.toBeNull()
      for (const s of b.standings) {
        expect(s.assets).toBeNull()
        expect(s.rank).toBe(1)
      }
      const me = (await my(f.players[1], f.code)).me!
      expect(me.assets).toBeNull()
      expect(me.rank).toBe(1)
      const truth = (await hostView(f)).host.prices.find((h) => h.round === round)!.prices
      expect(truth[2]).toBe(round === 2 ? 11000 : 12000)
      await settle(f, round, flat(round === 2 ? 12000 : 13000))
    }

    const b = await board(f)
    expect(b.round).toBe(4)
    expect(b.hidden).toEqual(flat(0).map(() => false))
    expect(priceAt(b, 4)[2]).toBe(13000)
    expect(priceAt(b, 2)[2]).toBeNull()
    expect(priceAt(b, 3)[2]).toBeNull()
    const stat = (round: number) => b.stats.find((s) => s.round === round)!
    expect(stat(1).buy[2]).toBeNull()
    expect(stat(2).hold[2]).toBeNull()
    expect(stat(3).buy[2]).toBe(0)
    expect(stat(1).buy[0]).toBe(0)
    expect(b.standings.every((s) => s.assets === 100000)).toBe(true)
  })

  test("같은 라운드에 같은 종목 시크릿 둘은 효과 한 번이고 둘 다 소멸한다", async () => {
    const f = await room(2)
    await start(f)
    expect(await secret(f.players[0], f.code, 4)).toEqual({ ok: true })
    expect(await secret(f.players[1], f.code, 4)).toEqual({ ok: true })
    expect(await secret(f.players[1], f.code, 5)).toMatchObject({ ok: false, reason: "used" })
    const hiddenAt: boolean[] = []
    for (let round = 1; round <= 3; round++) {
      await settle(f, round, flat(10000))
      hiddenAt.push((await board(f)).hidden[4])
    }
    expect(hiddenAt).toEqual([true, true, false]) // 2·3라운드만
  })

  test("마지막 라운드 시크릿 거부와 최종 결과", async () => {
    const f = await room(3)
    await start(f, 8)
    expect(await trade(f.players[0], f.code, 0, 2)).toMatchObject({ ok: true, cash: 80000 })
    for (let round = 1; round <= 7; round++) {
      if (round === 6) expect(await secret(f.players[1], f.code, 1)).toEqual({ ok: true }) // 7·8라운드 가림
      await settle(f, round, flat(10000 + round * 1000))
    }
    expect(await secret(f.players[2], f.code, 0)).toMatchObject({ ok: false, reason: "last_round" })
    await settle(f, 8, flat(15000))
    expect(await trade(f.players[0], f.code, 0, 1)).toMatchObject({ ok: false, reason: "closed" })

    const b = await board(f)
    expect(b).toMatchObject({ status: "ended", final: true, stage: 4 })
    expect(b.history.map((h) => h.round)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    for (const h of b.history) expect(h.prices.every((p) => p !== null)).toBe(true)
    expect(priceAt(b, 9)).toEqual(flat(15000))
    expect(b.hidden.every((h) => !h)).toBe(true)
    const by = (name: string) => b.standings.find((s) => s.name === name)!
    expect(by("S1")).toMatchObject({ rank: 1, assets: 80000 + 2 * 15000 })
    expect(by("S2")).toMatchObject({ rank: 2, assets: 100000 })
    expect(by("S3")).toMatchObject({ rank: 2, assets: 100000 })
  }, 60000)

  test("큰 가격에서도 자산 계산", async () => {
    const f = await room(1)
    await start(f)
    await trade(f.players[0], f.code, 0, 2)
    await settle(f, 1, flat(1_000_000_000))
    const me = (await my(f.players[0], f.code)).me!
    expect(me.assets).toBe(80000 + 2 * 1_000_000_000)
    expect((await board(f)).standings[0].assets).toBe(80000 + 2 * 1_000_000_000)
  })

  test("종목 수는 게임의 회사 수를 따른다(8종목)", async () => {
    const f = await room(1)
    await start(f)
    const p = f.players[0]
    expect(await trade(p, f.code, N, 1)).toMatchObject({ ok: false, reason: "invalid" })
    expect(await trade(p, f.code, N - 1, 1)).toMatchObject({ ok: true, holdings: [...Array(N - 1).fill(0), 1] })
    expect(await secret(p, f.code, N)).toEqual({ ok: false, reason: "invalid" })
    await settle(f, 1, flat(12000))
    const b = await board(f)
    expect(b.companies).toHaveLength(N)
    expect(b.hidden).toHaveLength(N)
    expect(b.stats[0].hold).toEqual([...Array(N - 1).fill(0), 1])
    expect(priceAt(b, 2)).toEqual(flat(12000))
  })

  test("순위에 이전 라운드 순위가 함께 온다(첫 정산 전·후에는 null)", async () => {
    const f = await room(2)
    await start(f)
    const rankOf = (b: Board, name: string) => b.standings.find((s) => s.name === name)!
    expect(rankOf(await board(f), "S1").prev_rank).toBeNull()
    await trade(f.players[0], f.code, 0, 1)
    await settle(f, 1, flat(20000)) // S1 110,000 → 1위, S2 100,000 → 2위
    let b = await board(f)
    expect(rankOf(b, "S1")).toMatchObject({ rank: 1, prev_rank: null })
    expect(rankOf(b, "S2")).toMatchObject({ rank: 2, prev_rank: null })
    await settle(f, 2, flat(100)) // S1 90,100 → 2위, S2 → 1위
    b = await board(f)
    expect(rankOf(b, "S1")).toMatchObject({ rank: 2, prev_rank: 1 })
    expect(rankOf(b, "S2")).toMatchObject({ rank: 1, prev_rank: 2 })
  })

  test("종목별 매입 금액: 사면 더하고, 팔면 가진 비율만큼 줄인다(평균 단가 유지)", async () => {
    const f = await room(1)
    await start(f)
    const p = f.players[0]
    expect((await my(p, f.code)).me!.cost).toEqual(flat(0))
    expect(await trade(p, f.code, 0, 2)).toMatchObject({ ok: true, cost: arr(20000) }) // 10,000원 × 2
    await settle(f, 1, flat(12000))
    await sleep(2100)
    expect(await trade(p, f.code, 0, 1)).toMatchObject({ ok: true, cost: arr(32000) }) // + 12,000원
    await sleep(2100)
    // 3주 중 1주를 팔면 매입 금액도 1/3 줄어든다: 32,000 − round(32,000 / 3)
    expect(await trade(p, f.code, 0, -1)).toMatchObject({ ok: true, holdings: arr(2), cost: arr(21333) })
    expect((await my(p, f.code)).me!.cost).toEqual(arr(21333))
    await sleep(2100)
    expect(await trade(p, f.code, 0, -2)).toMatchObject({ ok: true, holdings: flat(0), cost: flat(0) })
  }, 30000)

  test("내보낸 참가자는 순위에서 빠지고 보유는 보유 총량에 남는다", async () => {
    const f = await room(2)
    await start(f)
    await trade(f.players[1], f.code, 0, 2)
    const pid = (await my(f.players[1], f.code)).participant!.id
    await rpc(f.host, "party_kick", { p_participant_id: pid })
    expect((await board(f)).standings.map((s) => s.name)).toEqual(["S1"])
    await close(f, 1)
    expect((await input(f, 1)).hold[0]).toBe(2)
  })
})
