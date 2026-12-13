// 얼음판 대소동(게임 ice) 통합 테스트: 테이블·시작·라운드 열기·넘기기·조회, 입찰·시연·되돌리기·실패 처리. 원격 Supabase 에 실제 익명 사용자와 방을 만든다(방은 끝나면 닫힌다).
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { mulberry32 } from "@/lib/game/cube-count"
import {
  CENTER,
  CENTER_RING,
  TILE_MAX,
  applyMoves,
  generateBoard,
  isSolved,
  planRound,
  slide,
  slidePath,
  type Board as Engine,
  type Dir,
  type Positions,
  type Tiles,
} from "@/lib/game/ice-slide"
import { solve } from "@/lib/game/ice-slide-solver"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom } from "./helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Fx = { code: string; host: SupabaseClient; display: SupabaseClient; players: SupabaseClient[] }
type Pair = [number, number]
type Bid = { participant_id: string; name: string; value: number; failed: boolean }
type DemoMove = { a: number; d: number; from: number; to: number }
type Demo = { participant_id: string; name: string; bid: number; moves: DemoMove[]; undos: number }
type Round = {
  number: number
  target: number
  start_positions: number[]
  phase: string
  remaining_ms: number | null
  ready_ms: number | null
  bids: Bid[]
  demo: Demo | null
  outcome: string | null
  winner_id: string | null
  final_positions: number[] | null
  solution: Pair[] | null
  solution_len: number | null
  solution_exceeded: boolean
  tiles: Tiles
  bonus: boolean
  bonus_awarded: boolean | null
}
type Board = {
  status: string
  target_count: number
  mode: string
  walls: number[] | null
  targets: { cell: number; color: number | null; shape: number | null }[] | null
  positions: number[] | null
  used: number[]
  round: Round | null
  standings: { id: string; name: string; score: number; rank: number; targets: number[]; bonuses: number }[]
  participant_count: number
}
type BoardView = { changed: boolean; version: number; board: Board }
type HostView = BoardView & {
  room: { code: string; listed: boolean; max_participants: number }
  host: { solution: Pair[] | null; solution_len: number | null; solution_exceeded: boolean }
}
type MyView = { joined: boolean; kicked: boolean; participant: { id: string; name: string } | null; board: Board | null }
type LobbyRoom = { code: string; round_number: number | null; playing: boolean }

async function room(n: number, withDisplay = true): Promise<Fx> {
  const host = (await newAnonClient()).client
  const created = await createPartyRoom<Created>(host, "ice")
  const display = withDisplay ? (await newAnonClient()).client : host
  if (withDisplay) await rpc(display, "party_register_display", { p_code: created.code, p_key: created.display_key })
  const players: SupabaseClient[] = []
  for (let i = 0; i < n; i++) {
    const { client } = await newAnonClient()
    await rpc(client, "party_join_room", { p_code: created.code, p_name: `I${i + 1}` })
    players.push(client)
  }
  return { code: created.code, host, display, players }
}

const configure = (f: Fx, targetCount: number, mode: string) =>
  rpc(f.host, "ice_configure", { p_code: f.code, p_target_count: targetCount, p_mode: mode })
const start = (f: Fx, b: Engine) => rpc(f.host, "ice_start", { p_code: f.code, p_walls: b.walls, p_targets: b.targets })
const EMPTY: Tiles = { snow: [], slopes: [], tunnels: [] }
/** 타일·보너스까지 넘겨 라운드를 연다 */
const openTiled = (
  f: Fx,
  number: number,
  target: number,
  positions: Positions,
  solution: Pair[] | null,
  tiles: unknown,
  bonus: boolean,
) =>
  rpc(f.host, "ice_open_round", {
    p_code: f.code,
    p_number: number,
    p_target: target,
    p_positions: positions,
    p_solution: solution,
    p_tiles: tiles,
    p_bonus: bonus,
  })
/** 타일 없는 라운드 */
const openRound = (f: Fx, number: number, target: number, positions: Positions, solution: Pair[] | null) =>
  openTiled(f, number, target, positions, solution, EMPTY, false)
const skip = (f: Fx, number: number) => rpc(f.host, "ice_skip", { p_code: f.code, p_number: number })
const board = async (f: Fx) => (await rpc<BoardView>(f.display, "ice_get_board_view", { p_code: f.code })).board
const hostView = (f: Fx) => rpc<HostView>(f.host, "ice_get_host_view", { p_code: f.code })
const my = (c: SupabaseClient, code: string) => rpc<MyView>(c, "ice_get_my_view", { p_code: code })
const listed = async (c: SupabaseClient, code: string) =>
  (await rpc<LobbyRoom[]>(c, "party_list_rooms", { p_game: "ice" })).find((r) => r.code === code)

/** 풀리는(상한 안의) 라운드를 뽑는다 */
function plan(b: Engine, positions: Positions | null, used: number[], rng: () => number) {
  for (let i = 0; i < 20; i++) {
    const p = planRound(b, { positions, mode: "carry", used }, rng)
    const res = solve(b, p.positions, b.targets[p.target], { maxStates: 500_000 })
    if (res.moves) return { ...p, moves: res.moves, pairs: res.moves.map((m) => [m.animal, m.dir] as Pair) }
    positions = null // 못 풀면 무작위 배치로 다시
  }
  throw new Error("풀리는 라운드를 못 찾음")
}

describe("얼음판 대소동: 시작·라운드", () => {
  test("방 만들기·설정·시작, 목록에 진행 중으로 보인다", async () => {
    const f = await room(1)
    const lobby = (await my(f.players[0], f.code)).board!
    expect(lobby).toMatchObject({ status: "lobby", target_count: 17, mode: "carry", walls: null, targets: null, positions: null, used: [], round: null, participant_count: 1 })
    expect(await listed(f.host, f.code)).toMatchObject({ playing: false, round_number: null })

    await expect(configure(f, 9, "carry")).rejects.toThrow("invalid_settings")
    await expect(configure(f, 8, "fixed")).rejects.toThrow("invalid_settings")
    await expect(rpc(f.players[0], "ice_configure", { p_code: f.code, p_target_count: 8, p_mode: "random" })).rejects.toThrow("not_host")
    await configure(f, 12, "random")
    expect(await board(f)).toMatchObject({ target_count: 12, mode: "random" })

    const b = generateBoard(mulberry32(11))
    await start(f, b)
    const started = await board(f)
    expect(started).toMatchObject({ status: "playing", walls: b.walls, targets: b.targets, round: null, used: [] })
    expect(started.standings).toEqual([expect.objectContaining({ name: "I1", score: 0, rank: 1, targets: [] })])
    expect(await listed(f.host, f.code)).toMatchObject({ playing: true, round_number: null })
    await expect(configure(f, 8, "carry")).rejects.toThrow("game_started")
    await expect(start(f, b)).rejects.toThrow("game_started")

    const p = plan(b, null, [], mulberry32(1))
    await openRound(f, 1, p.target, p.positions, p.pairs)
    expect(await listed(f.host, f.code)).toMatchObject({ playing: true, round_number: 1 })

    // 참가자가 없으면 시작할 수 없다
    const empty = await room(0, false)
    await expect(start(empty, b)).rejects.toThrow("invalid_participants")
  })

  test("잘못된 보드는 invalid_puzzle (벽 대칭 깨짐, 목표 중복)", async () => {
    const f = await room(1, false)
    const b = generateBoard(mulberry32(12))
    const bad = (walls: number[], targets = b.targets) => rpc(f.host, "ice_start", { p_code: f.code, p_walls: walls, p_targets: targets })
    const tweak = (cell: number, fn: (w: number) => number) => b.walls.map((w, i) => (i === cell ? fn(w) : w))

    await expect(bad(tweak(5 * 16 + 5, (w) => w ^ 2))).rejects.toThrow("invalid_puzzle") // 한쪽만 오른쪽 벽
    await expect(bad(tweak(3, (w) => w & ~1))).rejects.toThrow("invalid_puzzle") // 위 가장자리 벽 빠짐
    await expect(bad(tweak(CENTER[0], () => 14))).rejects.toThrow("invalid_puzzle")
    await expect(bad(b.walls.slice(0, 255))).rejects.toThrow("invalid_puzzle")
    await expect(bad(tweak(0, () => 16))).rejects.toThrow("invalid_puzzle")

    const dupCell = b.targets.map((t, i) => (i === 1 ? { ...t, cell: b.targets[0].cell } : t))
    await expect(bad(b.walls, dupCell)).rejects.toThrow("invalid_puzzle")
    const kinded = b.targets.filter((t) => t.color !== null)
    const dupKind = b.targets.map((t) => (t === kinded[1] ? { ...t, color: kinded[0].color, shape: kinded[0].shape } : t))
    await expect(bad(b.walls, dupKind)).rejects.toThrow("invalid_puzzle")
    await expect(bad(b.walls, b.targets.slice(1))).rejects.toThrow("invalid_puzzle")
    const inCenter = b.targets.map((t, i) => (i === 0 ? { ...t, cell: CENTER[1] } : t))
    await expect(bad(b.walls, inCenter)).rejects.toThrow("invalid_puzzle")
    const twoRainbows = b.targets.map((t) => (t === kinded[0] ? { ...t, color: null, shape: null } : t))
    await expect(bad(b.walls, twoRainbows)).rejects.toThrow("invalid_puzzle")

    expect((await board(f)).status).toBe("lobby")
    await start(f, b)
    expect((await board(f)).status).toBe("playing")
  })

  test("라운드 열기: thinking, 결과 전에는 board view·my view 에 solution 이 없고 host view 에만 있다", async () => {
    const f = await room(1)
    const b = generateBoard(mulberry32(13))
    await start(f, b)
    const p = plan(b, null, [], mulberry32(2))
    await openRound(f, 1, p.target, p.positions, p.pairs)

    const shown = await board(f)
    expect(shown.positions).toEqual(p.positions)
    expect(shown.used).toEqual([p.target])
    expect(shown.round).toEqual({
      number: 1,
      target: p.target,
      start_positions: p.positions,
      phase: "thinking",
      remaining_ms: null,
      ready_ms: null,
      bids: [],
      demo: null,
      outcome: null,
      winner_id: null,
      final_positions: null,
      solution: null,
      solution_len: null,
      solution_exceeded: false,
      tiles: EMPTY,
      bonus: false,
      bonus_awarded: null,
    })
    const mine = await my(f.players[0], f.code)
    expect(mine.board!.round).toMatchObject({ solution: null, solution_len: null, solution_exceeded: false })
    for (const text of [JSON.stringify(mine), JSON.stringify(await rpc(f.display, "ice_get_board_view", { p_code: f.code }))]) {
      expect(text).not.toMatch(/"solution":\[/)
      expect(text).not.toMatch(/"solution_len":\d/)
    }
    const h = await hostView(f)
    expect(h.room).toMatchObject({ code: f.code, listed: true })
    expect(h.host).toEqual({ solution: p.pairs, solution_len: p.pairs.length, solution_exceeded: false })
    expect(h.board.round!.solution).toBeNull()
  })

  test("같은 라운드 두 번 열기는 무시된다", async () => {
    const f = await room(1, false)
    const b = generateBoard(mulberry32(14))
    await start(f, b)
    const p = plan(b, null, [], mulberry32(3))
    await openRound(f, 1, p.target, p.positions, p.pairs)
    const before = await hostView(f)

    const other = plan(b, null, [p.target], mulberry32(4))
    await openRound(f, 1, other.target, other.positions, other.pairs)
    const after = await hostView(f)
    expect(after.version).toBe(before.version)
    expect(after.board.round).toMatchObject({ number: 1, target: p.target, start_positions: p.positions })
    expect(after.board.used).toEqual([p.target])

    // 이전 라운드가 끝나기 전, 번호 건너뛰기는 거절
    await expect(openRound(f, 2, other.target, other.positions, other.pairs)).rejects.toThrow("invalid_settings")
    await skip(f, 1)
    await expect(openRound(f, 3, other.target, other.positions, other.pairs)).rejects.toThrow("invalid_settings")
  })

  test("잘못된 해(풀지 못함)를 보내면 invalid_puzzle", async () => {
    const f = await room(1, false)
    const b = generateBoard(mulberry32(15))
    await start(f, b)
    const p = plan(b, null, [], mulberry32(5))
    const open = (target: number, positions: Positions, solution: unknown) =>
      rpc(f.host, "ice_open_round", {
        p_code: f.code,
        p_number: 1,
        p_target: target,
        p_positions: positions,
        p_solution: solution,
        p_tiles: EMPTY,
        p_bonus: false,
      })

    // 최단 해의 앞부분은 목표에 닿지 않는다
    await expect(open(p.target, p.positions, p.pairs.slice(0, -1))).rejects.toThrow("invalid_puzzle")
    await expect(open(p.target, p.positions, [...p.pairs.slice(0, -1), [4, 0]])).rejects.toThrow("invalid_puzzle")
    await expect(open(p.target, p.positions, [...p.pairs, [0]])).rejects.toThrow("invalid_puzzle")
    await expect(open(p.target, p.positions, Array(31).fill([0, 0]))).rejects.toThrow("invalid_puzzle")
    // 목표·위치 검사
    await expect(open(17, p.positions, null)).rejects.toThrow("invalid_puzzle")
    await expect(open(p.target, [CENTER[0], ...p.positions.slice(1)], null)).rejects.toThrow("invalid_puzzle")
    await expect(open(p.target, [p.positions[0], p.positions[0], p.positions[2], p.positions[3]], null)).rejects.toThrow("invalid_puzzle")
    await expect(open(p.target, p.positions.slice(0, 3), null)).rejects.toThrow("invalid_puzzle")
    // 목표에 이미 서 있으면 안 된다
    const t = b.targets[p.target]
    const standing = p.positions.map((c, i) => (i === (t.color ?? 0) ? t.cell : c))
    if (new Set(standing).size === 4) await expect(open(p.target, standing, null)).rejects.toThrow("invalid_puzzle")

    expect((await board(f)).round).toBeNull()
    await open(p.target, p.positions, p.pairs)
    expect((await board(f)).round!.number).toBe(1)
  })

  test("thinking 에서 넘기기: outcome none, 다음 위치 = 최적해 끝 위치, solution 공개", async () => {
    const f = await room(1)
    const b = generateBoard(mulberry32(16))
    await start(f, b)
    const p = plan(b, null, [], mulberry32(6))
    await openRound(f, 1, p.target, p.positions, p.pairs)
    await skip(f, 1)

    const end = applyMoves(b, p.positions, p.moves)
    const shown = await board(f)
    expect(shown.status).toBe("playing")
    expect(shown.positions).toEqual(end)
    expect(shown.round).toMatchObject({
      number: 1,
      phase: "result",
      outcome: "none",
      winner_id: null,
      final_positions: end,
      start_positions: p.positions,
      solution: p.pairs,
      solution_len: p.pairs.length,
      solution_exceeded: false,
      remaining_ms: null,
      demo: null,
    })
    expect(shown.standings.map((s) => s.score)).toEqual([0])
    expect((await my(f.players[0], f.code)).board!.round!.solution).toEqual(p.pairs)

    // 다시 넘겨도 아무 일 없다
    const v = (await hostView(f)).version
    await skip(f, 1)
    expect((await hostView(f)).version).toBe(v)

    // 다음 라운드는 끝 위치에서
    const next = plan(b, end, [p.target], mulberry32(7))
    await openRound(f, 2, next.target, next.positions, next.pairs)
    expect((await board(f)).used.sort((x, y) => x - y)).toEqual([p.target, next.target].sort((x, y) => x - y))
  })

  test("목표 수만큼 넘기면 ended", async () => {
    const f = await room(1)
    await configure(f, 8, "carry")
    const b = generateBoard(mulberry32(17))
    await start(f, b)
    const rng = mulberry32(8)
    for (let n = 1; n <= 8; n++) {
      const cur = await board(f)
      const p = planRound(b, { positions: cur.positions, mode: "carry", used: cur.used }, rng)
      await openRound(f, n, p.target, p.positions, null) // 상한 초과(해 없음)도 받는다
      await skip(f, n)
      const after = await board(f)
      expect(after.round).toMatchObject({ number: n, phase: "result", outcome: "none", final_positions: p.positions, solution: null, solution_len: null, solution_exceeded: true })
      expect(after.positions).toEqual(p.positions)
      expect(after.status).toBe(n === 8 ? "ended" : "playing")
    }
    const ended = await board(f)
    expect(new Set(ended.used).size).toBe(8)
    expect(await listed(f.host, f.code)).toMatchObject({ playing: false, round_number: 8 })
    const p = planRound(b, { positions: ended.positions, mode: "carry", used: ended.used }, rng)
    await expect(openRound(f, 9, p.target, p.positions, null)).rejects.toThrow("invalid_settings")
  }, 60000)

  test("게임 중에 새 참가자가 들어올 수 있다", async () => {
    const f = await room(1)
    const b = generateBoard(mulberry32(18))
    await start(f, b)
    const late = (await newAnonClient()).client
    expect(await my(late, f.code)).toMatchObject({ joined: false, kicked: false, participant: null, board: null })
    await rpc(late, "party_join_room", { p_code: f.code, p_name: "늦게" })
    const mine = await my(late, f.code)
    expect(mine).toMatchObject({ joined: true, kicked: false, participant: { name: "늦게" } })
    expect(mine.board!.status).toBe("playing")
    const shown = await board(f)
    expect(shown.participant_count).toBe(2)
    expect(shown.standings.map((s) => [s.name, s.score, s.rank])).toEqual([
      ["I1", 0, 1],
      ["늦게", 0, 1],
    ])
    // 참가자가 아닌 사람은 보드를 볼 수 없다
    const stranger = (await newAnonClient()).client
    await expect(rpc(stranger, "ice_get_board_view", { p_code: f.code })).rejects.toThrow("not_participant")
  })

  test("최적해 검증: 시드 보드 5개에서 solve 결과로 연 라운드는 모두 받아진다", async () => {
    for (let seed = 101; seed <= 105; seed++) {
      const f = await room(1, false)
      const b = generateBoard(mulberry32(seed))
      await start(f, b)
      const p = plan(b, null, [], mulberry32(seed * 7))
      await openRound(f, 1, p.target, p.positions, p.pairs)
      await skip(f, 1)
      // 서버 _ice_apply 의 끝 위치가 TS applyMoves 와 같다
      expect((await board(f)).positions).toEqual(applyMoves(b, p.positions, p.moves))
    }
  }, 60000)
})

// ── 입찰과 시연 ─────────────────────────────────────────────

type Result = { ok: boolean; reason?: string; positions?: number[]; solved?: boolean }

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const bid = (c: SupabaseClient, code: string, value: number) => rpc<Result>(c, "ice_bid", { p_code: code, p_value: value })
const tick = (c: SupabaseClient, code: string, number: number) => rpc<null>(c, "ice_tick", { p_code: code, p_number: number })
const move = (c: SupabaseClient, code: string, animal: number, dir: number) =>
  rpc<Result>(c, "ice_move", { p_code: code, p_animal: animal, p_dir: dir })
const undo = (c: SupabaseClient, code: string) => rpc<Result>(c, "ice_undo", { p_code: code })
const giveUp = (c: SupabaseClient, code: string) => rpc<Result>(c, "ice_give_up", { p_code: code })
const closeBidding = (f: Fx, number: number) => rpc<null>(f.host, "ice_close_bidding", { p_code: f.code, p_number: number })
const idOf = async (c: SupabaseClient, code: string) => (await my(c, code)).participant!.id
const version = async (f: Fx) => (await hostView(f)).version
const round = async (f: Fx) => (await board(f)).round!

/** 참가자 n 명, 시드 보드로 시작하고 풀리는 1라운드를 연다 */
async function playing(n: number, seed: number) {
  const f = await room(n)
  const b = generateBoard(mulberry32(seed))
  await start(f, b)
  const p = plan(b, null, [], mulberry32(seed * 3))
  await openRound(f, 1, p.target, p.positions, p.pairs)
  return { f, b, p, target: b.targets[p.target] }
}

/** 입찰들([참가자 번호, 값])을 차례로 넣고 입찰 마감으로 바로 시연으로 넘긴 뒤 준비 3초를 기다린다 */
async function toDemo(f: Fx, bids: [number, number][]) {
  for (const [i, value] of bids) expect(await bid(f.players[i], f.code, value)).toEqual({ ok: true, value })
  await closeBidding(f, (await round(f)).number)
  await wait(3200)
}

/** 움직이면서 목표에는 닿지 않는 이동 (rng 가 있으면 그중 무작위) */
function safeMove(b: Engine, pos: Positions, target: Engine["targets"][number], rng?: () => number) {
  const options: { animal: number; dir: Dir }[] = []
  for (let animal = 0; animal < 4; animal++) {
    for (const dir of [0, 1, 2, 3] as Dir[]) {
      const to = slide(b, pos, animal, dir)
      if (to === pos[animal]) continue
      const next = pos.slice()
      next[animal] = to
      if (!isSolved(target, next)) options.push({ animal, dir })
    }
  }
  if (options.length === 0) throw new Error("안전한 이동이 없음")
  return options[rng ? Math.floor(rng() * options.length) : 0]
}

const withMove = (b: Engine, pos: Positions, m: { animal: number; dir: Dir }) =>
  pos.map((c, i) => (i === m.animal ? slide(b, pos, m.animal, m.dir) : c))

describe("입찰과 시연", () => {
  test("첫 입찰이 bidding 과 60초 마감을 시작한다", async () => {
    const { f } = await playing(1, 201)
    expect(await bid(f.players[0], f.code, 5)).toEqual({ ok: true, value: 5 })
    const rd = await round(f)
    expect(rd.phase).toBe("bidding")
    expect(rd.remaining_ms).toBeGreaterThanOrEqual(59000)
    expect(rd.remaining_ms).toBeLessThanOrEqual(60000)
    expect(rd.bids).toEqual([{ participant_id: await idOf(f.players[0], f.code), name: "I1", value: 5, failed: false }])
    expect(rd.demo).toBeNull()
  })

  test("더 낮은 입찰은 마감을 리셋, 같거나 높은 입찰은 리셋하지 않는다, 내 입찰은 낮추기만", async () => {
    const { f } = await playing(3, 202)
    const [a, b, c] = f.players
    await bid(a, f.code, 10)
    await wait(2000)
    expect(await bid(b, f.code, 12)).toEqual({ ok: true, value: 12 }) // 더 높음
    expect((await round(f)).remaining_ms).toBeLessThanOrEqual(58500)
    expect(await bid(c, f.code, 10)).toEqual({ ok: true, value: 10 }) // 최저와 같음
    expect((await round(f)).remaining_ms).toBeLessThanOrEqual(58500)
    expect(await bid(a, f.code, 10)).toEqual({ ok: false, reason: "not_lower" })
    expect(await bid(a, f.code, 11)).toEqual({ ok: false, reason: "not_lower" })
    expect(await bid(b, f.code, 11)).toEqual({ ok: true, value: 11 }) // 내 입찰은 낮췄지만 최저(10)보다 낮지는 않음
    expect((await round(f)).remaining_ms).toBeLessThanOrEqual(58500)
    expect(await bid(a, f.code, 8)).toEqual({ ok: true, value: 8 }) // 새 최저
    const rd = await round(f)
    expect(rd.remaining_ms).toBeGreaterThanOrEqual(59000)
    expect(rd.bids.map((x) => [x.name, x.value])).toEqual([
      ["I1", 8],
      ["I3", 10],
      ["I2", 11],
    ])
  })

  test("동시 입찰: 두 사람이 동시에 낮은 수를 부르면 둘 다 기록되고 순서가 정해진다", async () => {
    const { f } = await playing(3, 203)
    const [a, b, c] = f.players
    await bid(a, f.code, 10)
    await wait(2500)
    const same = await Promise.all([bid(b, f.code, 5), bid(c, f.code, 5)])
    expect(same).toEqual([
      { ok: true, value: 5 },
      { ok: true, value: 5 },
    ])
    let rd = await round(f)
    expect(rd.remaining_ms).toBeGreaterThanOrEqual(58500) // 리셋됨
    expect(rd.bids.map((x) => x.value)).toEqual([5, 5, 10])
    expect(new Set(rd.bids.slice(0, 2).map((x) => x.name))).toEqual(new Set(["I2", "I3"]))
    expect(rd.bids[2].name).toBe("I1")

    // 서로 다른 낮은 수를 동시에: 더 낮은 쪽이 1순위
    const diff = await Promise.all([bid(b, f.code, 4), bid(c, f.code, 3)])
    expect(diff).toEqual([
      { ok: true, value: 4 },
      { ok: true, value: 3 },
    ])
    rd = await round(f)
    expect(rd.bids.map((x) => [x.name, x.value])).toEqual([
      ["I3", 3],
      ["I2", 4],
      ["I1", 10],
    ])
    expect(rd.remaining_ms).toBeGreaterThanOrEqual(58500)
  })

  test("범위 밖 입찰은 invalid", async () => {
    const { f } = await playing(1, 204)
    const a = f.players[0]
    for (const v of [0, 31, -1]) expect(await bid(a, f.code, v)).toEqual({ ok: false, reason: "invalid" })
    expect((await round(f)).phase).toBe("thinking")
    expect(await bid(a, f.code, 30)).toEqual({ ok: true, value: 30 })
    expect(await bid(a, f.code, 1)).toEqual({ ok: true, value: 1 })
    expect((await round(f)).bids.map((x) => x.value)).toEqual([1])
    // 참가자가 아니면 입찰할 수 없다
    await expect(bid(f.host, f.code, 3)).rejects.toThrow("not_participant")
  })

  test("마감 뒤 입찰은 closed, tick 이 demo 를 시작하고 시연자는 최저 입찰자", async () => {
    const { f, p } = await playing(2, 205)
    const [a, b] = f.players
    await bid(b, f.code, 9)
    await bid(a, f.code, 7)
    // 마감 전 tick 은 아무 일 없음
    const v = await version(f)
    await tick(b, f.code, 1)
    expect(await version(f)).toBe(v)

    await wait((await round(f)).remaining_ms! + 1000)
    expect(await bid(b, f.code, 3)).toEqual({ ok: false, reason: "closed" })
    expect((await round(f)).phase).toBe("bidding") // 아직 아무도 tick 하지 않음

    // 진행자가 아니라 참가자(1순위가 아닌 사람)의 tick 으로 넘어간다
    await tick(b, f.code, 1)
    const rd = await round(f)
    expect(rd.phase).toBe("demo")
    expect(rd.demo).toEqual({ participant_id: await idOf(a, f.code), name: "I1", bid: 7, moves: [], undos: 0 })
    expect(rd.ready_ms).toBeGreaterThan(1500)
    expect(rd.ready_ms).toBeLessThanOrEqual(3000)
    expect(rd.remaining_ms).toBeGreaterThan(61500)
    expect(rd.remaining_ms).toBeLessThanOrEqual(63000)
    expect((await board(f)).positions).toEqual(p.positions)
    expect(await bid(b, f.code, 2)).toEqual({ ok: false, reason: "closed" })
  }, 90_000)

  test("시연자가 아니면 not_demo, 준비 3초 전에는 not_ready", async () => {
    const { f, b, p, target } = await playing(2, 206)
    const [a, c] = f.players
    const m = safeMove(b, p.positions, target)
    expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_demo" }) // thinking
    await bid(a, f.code, 5)
    await bid(c, f.code, 6)
    expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_demo" }) // bidding
    await closeBidding(f, 1)
    expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_ready" })
    expect(await move(c, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_demo" })
    expect(await undo(a, f.code)).toEqual({ ok: false, reason: "empty" })
    await expect(move(f.host, f.code, m.animal, m.dir)).rejects.toThrow("not_participant")

    await wait(3200)
    expect(await move(c, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_demo" })
    for (const [animal, dir] of [[4, 0], [-1, 0], [0, 4], [0, -1]]) {
      expect(await move(a, f.code, animal, dir)).toEqual({ ok: false, reason: "invalid" })
    }
    const next = withMove(b, p.positions, m)
    expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: true, positions: next, solved: false })
  }, 30000)

  test("ice_move 결과가 TS slide 와 같다", async () => {
    const { f, b, p, target } = await playing(1, 207)
    const a = f.players[0]
    await toDemo(f, [[0, 30]])
    const rng = mulberry32(77)
    let pos = p.positions
    const expected: DemoMove[] = []
    for (let i = 0; i < 20; i++) {
      const m = safeMove(b, pos, target, rng)
      const next = withMove(b, pos, m)
      expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: true, positions: next, solved: false })
      expected.push({ a: m.animal, d: m.dir, from: pos[m.animal], to: next[m.animal] })
      pos = next
    }
    const shown = await board(f)
    expect(shown.positions).toEqual(pos)
    expect(shown.round!.demo).toMatchObject({ bid: 30, moves: expected, undos: 0 })
  }, 40000)

  test("제자리 이동은 no_move, 입찰값 초과는 limit, 되돌리기는 하나씩", async () => {
    const { f, b, p, target } = await playing(1, 208)
    const a = f.players[0]
    await toDemo(f, [[0, 2]])
    const m1 = safeMove(b, p.positions, target)
    const pos1 = withMove(b, p.positions, m1)
    expect(await move(a, f.code, m1.animal, m1.dir)).toEqual({ ok: true, positions: pos1, solved: false })
    // 막힌 쪽으로 다시 = 제자리
    expect(await move(a, f.code, m1.animal, m1.dir)).toEqual({ ok: false, reason: "no_move" })
    const m2 = safeMove(b, pos1, target)
    const pos2 = withMove(b, pos1, m2)
    expect(await move(a, f.code, m2.animal, m2.dir)).toEqual({ ok: true, positions: pos2, solved: false })
    const m3 = safeMove(b, pos2, target)
    expect(await move(a, f.code, m3.animal, m3.dir)).toEqual({ ok: false, reason: "limit" })

    expect(await undo(a, f.code)).toEqual({ ok: true, positions: pos1 })
    expect((await round(f)).demo).toMatchObject({ moves: [{ a: m1.animal, d: m1.dir }], undos: 1 })
    expect(await undo(a, f.code)).toEqual({ ok: true, positions: p.positions })
    const rd = await round(f)
    expect(rd.demo).toMatchObject({ moves: [], undos: 2 })
    expect((await board(f)).positions).toEqual(p.positions)
    expect(await undo(a, f.code)).toEqual({ ok: false, reason: "empty" })
    // 되돌린 만큼 다시 움직일 수 있다
    expect(await move(a, f.code, m1.animal, m1.dir)).toEqual({ ok: true, positions: pos1, solved: false })
  }, 30000)

  test("도착하면 바로 success, 점수 1, 도착 뒤 이동 거절", async () => {
    const { f, b, p } = await playing(2, 209)
    const [a, c] = f.players
    await toDemo(f, [
      [0, p.moves.length],
      [1, p.moves.length + 3],
    ])
    let pos = p.positions
    for (let i = 0; i < p.moves.length; i++) {
      const m = p.moves[i]
      pos = withMove(b, pos, m)
      expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: true, positions: pos, solved: i === p.moves.length - 1 })
    }
    const aId = await idOf(a, f.code)
    const shown = await board(f)
    expect(pos).toEqual(applyMoves(b, p.positions, p.moves))
    expect(shown.positions).toEqual(pos)
    expect(shown.round).toMatchObject({
      phase: "result",
      outcome: "success",
      winner_id: aId,
      final_positions: pos,
      remaining_ms: null,
      solution: p.pairs,
      solution_len: p.pairs.length,
      bonus: false,
      bonus_awarded: false,
    })
    expect(shown.round!.demo).toMatchObject({ participant_id: aId, bid: p.moves.length, undos: 0 })
    expect(shown.round!.demo!.moves).toHaveLength(p.moves.length)
    expect(shown.standings[0]).toMatchObject({ id: aId, score: 1, rank: 1, targets: [p.target], bonuses: 0 })
    expect(shown.standings[1]).toMatchObject({ name: "I2", score: 0, rank: 2, bonuses: 0 })

    const m = p.moves[0]
    expect(await move(a, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_demo" })
    expect(await undo(a, f.code)).toEqual({ ok: false, reason: "not_demo" })
    expect(await giveUp(a, f.code)).toEqual({ ok: false, reason: "not_demo" })
    expect(await bid(c, f.code, 1)).toEqual({ ok: false, reason: "closed" })
  }, 30000)

  test("포기하면 위치가 시작 위치로, 다음 입찰자가 시연", async () => {
    const { f, b, p, target } = await playing(2, 210)
    const [a, c] = f.players
    await toDemo(f, [
      [0, 5],
      [1, 6],
    ])
    const m = safeMove(b, p.positions, target)
    await move(a, f.code, m.animal, m.dir)
    expect((await board(f)).positions).not.toEqual(p.positions)

    expect(await giveUp(a, f.code)).toEqual({ ok: true })
    const shown = await board(f)
    expect(shown.positions).toEqual(p.positions)
    expect(shown.round!.phase).toBe("demo")
    expect(shown.round!.demo).toEqual({ participant_id: await idOf(c, f.code), name: "I2", bid: 6, moves: [], undos: 0 })
    expect(shown.round!.ready_ms).toBeGreaterThan(1500)
    expect(shown.round!.bids.map((x) => [x.name, x.failed])).toEqual([
      ["I1", true],
      ["I2", false],
    ])
    expect(await giveUp(a, f.code)).toEqual({ ok: false, reason: "not_demo" })
    expect(await move(c, f.code, m.animal, m.dir)).toEqual({ ok: false, reason: "not_ready" })
  }, 30000)

  test("모두 실패하면 none, 다음 위치 = 최적해 끝 위치", async () => {
    const { f, b, p, target } = await playing(2, 211)
    const [a, c] = f.players
    await toDemo(f, [
      [0, 5],
      [1, 6],
    ])
    const m = safeMove(b, p.positions, target)
    await move(a, f.code, m.animal, m.dir)
    expect(await giveUp(a, f.code)).toEqual({ ok: true })
    expect(await giveUp(c, f.code)).toEqual({ ok: true }) // 준비 중에도 포기할 수 있다

    const end = applyMoves(b, p.positions, p.moves)
    const shown = await board(f)
    expect(shown.positions).toEqual(end)
    expect(shown.round).toMatchObject({ phase: "result", outcome: "none", winner_id: null, final_positions: end, demo: null, solution: p.pairs })
    expect(shown.round!.bids.map((x) => x.failed)).toEqual([true, true])
    expect(shown.standings.map((s) => s.score)).toEqual([0, 0])
  }, 30000)

  test("내보내면 다음 시연자", async () => {
    const { f, b, p } = await playing(3, 212)
    const [a, c, d] = f.players
    const [aId, cId, dId] = await Promise.all([idOf(a, f.code), idOf(c, f.code), idOf(d, f.code)])
    await bid(a, f.code, 5)
    await bid(c, f.code, 6)
    await bid(d, f.code, 7)

    // 입찰 중에 내보내면 입찰 목록에서 빠진다
    await rpc(f.host, "party_kick", { p_participant_id: cId })
    let rd = await round(f)
    expect(rd.phase).toBe("bidding")
    expect(rd.bids.map((x) => x.name)).toEqual(["I1", "I3"])

    await closeBidding(f, 1)
    expect((await round(f)).demo!.participant_id).toBe(aId)
    // 시연자를 내보내면 바로 다음 입찰자(내보낸 사람은 건너뜀)
    await rpc(f.host, "party_kick", { p_participant_id: aId })
    rd = await round(f)
    expect(rd.phase).toBe("demo")
    expect(rd.demo).toMatchObject({ participant_id: dId, bid: 7, moves: [], undos: 0 })
    expect(rd.ready_ms).toBeGreaterThan(1500)
    expect(rd.bids.map((x) => x.name)).toEqual(["I3"])
    expect((await board(f)).positions).toEqual(p.positions)

    await rpc(f.host, "party_kick", { p_participant_id: dId })
    const end = applyMoves(b, p.positions, p.moves)
    rd = await round(f)
    expect(rd).toMatchObject({ phase: "result", outcome: "none", demo: null, final_positions: end })
  }, 30000)

  test("참가자도 tick 으로 진행할 수 있다", async () => {
    // 마감이 지난 뒤 참가자의 tick 으로 넘어가는 것은 위 "마감 뒤 입찰은 closed …" 테스트에서 확인한다(실제 60초 대기).
    // 여기서는 참가자·전광판·진행자 누구의 tick 이든 마감 전에는 아무 일도 없고, 방 밖 사람은 부를 수 없음을 확인한다.
    const { f } = await playing(2, 213)
    const [a, c] = f.players
    let v = await version(f)
    await tick(a, f.code, 1) // thinking
    expect(await version(f)).toBe(v)

    await bid(a, f.code, 5)
    await bid(c, f.code, 6)
    v = await version(f)
    for (const who of [c, f.display, f.host]) await tick(who, f.code, 1) // bidding, 마감 전
    await tick(c, f.code, 2) // 다른 라운드 번호
    expect(await version(f)).toBe(v)
    expect((await round(f)).phase).toBe("bidding")

    await closeBidding(f, 1)
    v = await version(f)
    for (const who of [c, a, f.display]) await tick(who, f.code, 1) // demo, 마감 전(준비 중 포함)
    expect(await version(f)).toBe(v)
    expect((await round(f)).demo!.name).toBe("I1")

    const stranger = (await newAnonClient()).client
    await expect(tick(stranger, f.code, 1)).rejects.toThrow("not_participant")
    await rpc(f.host, "party_kick", { p_participant_id: await idOf(c, f.code) })
    await expect(tick(c, f.code, 1)).rejects.toThrow("not_participant")
  }, 30000)

  test("진행자 skip 은 demo 에서 현재 시연자를 실패 처리", async () => {
    const { f, b, p } = await playing(2, 214)
    const [a, c] = f.players
    // 입찰 마감은 진행자 전용이고 bidding 에서만 동작한다
    await closeBidding(f, 1)
    expect((await round(f)).phase).toBe("thinking")
    await bid(a, f.code, 5)
    await bid(c, f.code, 6)
    await expect(rpc(a, "ice_close_bidding", { p_code: f.code, p_number: 1 })).rejects.toThrow("not_host")
    await closeBidding(f, 1)
    expect((await round(f)).demo!.name).toBe("I1")

    await skip(f, 2) // 다른 라운드 번호는 무시
    expect((await round(f)).demo!.name).toBe("I1")
    await skip(f, 1)
    let rd = await round(f)
    expect(rd.phase).toBe("demo")
    expect(rd.demo).toMatchObject({ participant_id: await idOf(c, f.code), bid: 6 })
    expect(rd.bids.map((x) => x.failed)).toEqual([true, false])

    await skip(f, 1)
    rd = await round(f)
    expect(rd).toMatchObject({ phase: "result", outcome: "none", demo: null, final_positions: applyMoves(b, p.positions, p.moves) })
  }, 30000)
})

// ── 특수 타일과 보너스 ──────────────────────────────────────

type Planned = ReturnType<typeof plan> & { tb: Engine; tiles: Tiles }

/** 타일(기본 TILE_MAX)을 놓고 풀리는 라운드를 뽑는다. tb = 타일을 반영한 보드 */
function planTiled(b: Engine, positions: Positions | null, used: number[], rng: () => number, counts = TILE_MAX): Planned {
  for (let i = 0; i < 20; i++) {
    const p = planRound(b, { positions, mode: "carry", used, counts }, rng)
    const tb: Engine = { ...b, tiles: p.tiles }
    const res = solve(tb, p.positions, b.targets[p.target], { maxStates: 500_000 })
    if (res.moves) return { ...p, tb, moves: res.moves, pairs: res.moves.map((m) => [m.animal, m.dir] as Pair) }
    positions = null
  }
  throw new Error("풀리는 타일 라운드를 못 찾음")
}

/** 시드를 올려 가며 조건에 맞는 보드·타일 라운드를 찾는다 */
function findTiled(from: number, ok: (b: Engine, p: Planned) => boolean) {
  for (let seed = from; seed < from + 60; seed++) {
    const b = generateBoard(mulberry32(seed))
    const p = planTiled(b, null, [], mulberry32(seed * 5))
    if (ok(b, p)) return { b, p }
  }
  throw new Error("조건에 맞는 타일 라운드를 못 찾음")
}

/** 참가자 n 명, 찾은 타일 라운드로 시작해 1라운드를 연다 */
async function playingTiled(n: number, from: number, opts: { bonus?: boolean; solution?: "null"; ok?: (b: Engine, p: Planned) => boolean } = {}) {
  const { b, p } = findTiled(from, opts.ok ?? (() => true))
  const f = await room(n)
  await start(f, b)
  await openTiled(f, 1, p.target, p.positions, opts.solution === "null" ? null : p.pairs, p.tiles, opts.bonus ?? false)
  return { f, b, p, tb: p.tb, target: b.targets[p.target] }
}

const sameCells = (x: number[], y: number[]) => x.length === y.length && x.every((c, i) => c === y[i])

/** 경사판·굴을 지나거나 눈더미에 멈추는 이동인가 */
const touchesTiles = (tb: Engine, pos: Positions, m: { animal: number; dir: Dir }) => {
  const path = slidePath(tb, pos, m.animal, m.dir)
  return path.waypoints.length > 0 || tb.tiles!.snow.includes(path.end)
}

/** 서버 ice_move 가 TS 와 같은 결과를 내는지 확인하고 다음 위치를 돌려준다 */
async function expectMove(c: SupabaseClient, code: string, tb: Engine, pos: Positions, animal: number, dir: Dir, target: Engine["targets"][number]) {
  const to = slide(tb, pos, animal, dir)
  if (to === pos[animal]) {
    expect(await move(c, code, animal, dir)).toEqual({ ok: false, reason: "no_move" })
    return pos
  }
  const next = pos.map((x, i) => (i === animal ? to : x))
  expect(await move(c, code, animal, dir)).toEqual({ ok: true, positions: next, solved: isSolved(target, next) })
  return next
}

/**
 * 손으로 만든 고리: 굴 t2 에서 오른쪽으로 나와 경사판 s1("/")에서 위로, s2("/")에서 오른쪽으로 꺾여 굴 t1 로 들어가면 다시 t2.
 * 동물 0(빨강, 경사판은 초록)은 t2 와 s1 사이에서 출발, 동물 1은 s1 바로 위(꺾인 다음 칸)에 있어 처음에는 s1 직전에서 멈춘다.
 * 동물 1을 비키면 동물 0의 오른쪽 이동은 끝없이 돈다(이웃 금지·목표·가운데·둘레는 지킨다).
 */
function loopLayout(b: Engine) {
  const targetCells = new Set(b.targets.map((t) => t.cell))
  const banned = (c: number) => targetCells.has(c) || CENTER.includes(c) || CENTER_RING.includes(c)
  for (let y = 2; y < 16; y++) {
    for (let y2 = 0; y2 <= y - 2; y2++) {
      for (let a = 0; a < 16; a++) {
        for (let bx = a + 3; bx < 14; bx++) {
          for (let cx = bx + 2; cx < 16; cx++) {
            const t2 = y * 16 + a
            const s1 = y * 16 + bx
            const s2 = y2 * 16 + bx
            const t1 = y2 * 16 + cx
            if ([t1, t2, s1, s2].some(banned)) continue
            const A = t2 + 1
            const B = s1 - 16
            if (CENTER.includes(A) || CENTER.includes(B)) continue
            const others: number[] = []
            for (let c = 0; c < 256 && others.length < 2; c++) {
              const r = Math.floor(c / 16)
              if (r === y || r === y - 1 || r === y2 || c % 16 === bx || CENTER.includes(c)) continue
              others.push(c)
            }
            const tiles: Tiles = {
              snow: [],
              slopes: [
                { cell: s1, color: 1, kind: "/" },
                { cell: s2, color: 1, kind: "/" },
              ],
              tunnels: [[t1, t2]],
            }
            const tb: Engine = { ...b, tiles }
            const positions = [A, B, ...others]
            const first = slidePath(tb, positions, 0, 1)
            if (first.looped || first.end !== s1 - 1) continue
            const afterFirst = positions.map((c, i) => (i === 0 ? first.end : c))
            for (const d of [0, 1, 2, 3] as Dir[]) {
              const to = slide(tb, afterFirst, 1, d)
              if (to === B) continue
              // 동물 0 을 다시 출발 칸 A 로 돌려놓을 수는 없으므로, 고리 검사는 s1 직전 칸에서 출발해 본다
              const cleared = afterFirst.map((c, i) => (i === 1 ? to : c))
              if (!slidePath(tb, cleared, 0, 1).looped) continue
              const states = [positions, afterFirst, cleared]
              const target = b.targets.findIndex((t) => states.every((s) => !isSolved(t, s)))
              if (target < 0) continue
              return { tiles, tb, positions, target, bDir: d }
            }
          }
        }
      }
    }
  }
  return null
}

describe("특수 타일과 보너스", () => {
  test("타일 없는 라운드: 뷰 tiles 가 정규형 빈 값, 기존 동작 그대로", async () => {
    const f = await room(1, false)
    const b = generateBoard(mulberry32(301))
    await start(f, b)
    // 빈 객체로 보내도 정규형으로 저장된다
    const p = plan(b, null, [], mulberry32(31))
    await openTiled(f, 1, p.target, p.positions, p.pairs, {}, false)
    let rd = await round(f)
    expect(rd).toMatchObject({ tiles: EMPTY, bonus: false, bonus_awarded: null })
    expect((await hostView(f)).board.round!.tiles).toEqual(EMPTY)
    await skip(f, 1)
    rd = await round(f)
    expect(rd).toMatchObject({ phase: "result", outcome: "none", tiles: EMPTY, bonus_awarded: null, final_positions: applyMoves(b, p.positions, p.moves) })
    expect((await board(f)).standings).toEqual([expect.objectContaining({ score: 0, bonuses: 0, targets: [] })])
  })

  test("ice_move 결과가 TS slide 와 같다: TILE_MAX 타일 라운드, 이동 30회 (경사판·굴 지나는 이동 포함되도록 배치 선택)", async () => {
    const full = (_: Engine, p: Planned) =>
      p.tiles.snow.length === TILE_MAX.snow && p.tiles.slopes.length === TILE_MAX.slope && p.tiles.tunnels.length === TILE_MAX.tunnel
    const { f, p, tb, target } = await playingTiled(1, 311, { ok: full })
    const a = f.players[0]
    expect((await round(f)).tiles).toEqual(p.tiles)
    await toDemo(f, [[0, 30]])
    const rng = mulberry32(78)
    let pos = p.positions
    let slopes = 0
    let tunnels = 0
    let snow = 0
    for (let i = 0; i < 30; i++) {
      // 타일에 닿는 이동을 먼저 고른다(없으면 아무 안전한 이동)
      let m = safeMove(tb, pos, target, rng)
      for (let k = 0; k < 12 && !touchesTiles(tb, pos, m); k++) m = safeMove(tb, pos, target, rng)
      const path = slidePath(tb, pos, m.animal, m.dir)
      if (path.waypoints.some((w) => tb.tiles!.slopes.some((s) => s.cell === w.cell))) slopes++
      if (path.waypoints.some((w) => w.teleport)) tunnels++
      if (tb.tiles!.snow.includes(path.end)) snow++
      pos = await expectMove(a, f.code, tb, pos, m.animal, m.dir, target)
    }
    expect(slopes).toBeGreaterThan(0)
    expect(tunnels).toBeGreaterThan(0)
    expect(snow).toBeGreaterThan(0)
    expect((await board(f)).positions).toEqual(pos)
  }, 60000)

  test("되돌리기 후 같은 이동을 다시 해도 결과가 같다", async () => {
    const tileMoves = (tb: Engine, pos: Positions, target: Engine["targets"][number]) => {
      const out: { animal: number; dir: Dir }[] = []
      for (let animal = 0; animal < 4; animal++) {
        for (const dir of [0, 1, 2, 3] as Dir[]) {
          const m = { animal, dir }
          const to = slide(tb, pos, animal, dir)
          if (to === pos[animal] || !touchesTiles(tb, pos, m) || isSolved(target, withMove(tb, pos, m))) continue
          out.push(m)
        }
      }
      return out
    }
    const { f, p, tb, target } = await playingTiled(1, 321, { ok: (b, q) => tileMoves(q.tb, q.positions, b.targets[q.target]).length >= 2 })
    const a = f.players[0]
    await toDemo(f, [[0, 30]])
    const [m1, m2] = tileMoves(tb, p.positions, target)
    const pos1 = await expectMove(a, f.code, tb, p.positions, m1.animal, m1.dir, target)
    expect(await undo(a, f.code)).toEqual({ ok: true, positions: p.positions })
    expect(await expectMove(a, f.code, tb, p.positions, m1.animal, m1.dir, target)).toEqual(pos1)
    // 한 번 더: 두 번째 타일 이동을 이어서 하고 되돌렸다가 다시
    const pos2 = withMove(tb, pos1, m2)
    if (pos2[m2.animal] !== pos1[m2.animal] && !isSolved(target, pos2)) {
      expect(await expectMove(a, f.code, tb, pos1, m2.animal, m2.dir, target)).toEqual(pos2)
      expect(await undo(a, f.code)).toEqual({ ok: true, positions: pos1 })
      expect(await expectMove(a, f.code, tb, pos1, m2.animal, m2.dir, target)).toEqual(pos2)
    }
    expect((await round(f)).demo).toMatchObject({ undos: 2 })
  }, 30000)

  test("고리 타일을 직접 보내도 ice_move 가 끝나고 결과를 돌려준다", async () => {
    let found: { b: Engine; layout: NonNullable<ReturnType<typeof loopLayout>> } | null = null
    for (let seed = 331; seed < 361 && !found; seed++) {
      const b = generateBoard(mulberry32(seed))
      const layout = loopLayout(b)
      if (layout) found = { b, layout }
    }
    expect(found).not.toBeNull()
    const { b, layout } = found!
    const f = await room(1, false)
    await start(f, b)
    // 서버는 고리 검사를 하지 않으므로 받아 준다(해는 null = "12번 넘게")
    await openTiled(f, 1, layout.target, layout.positions, null, layout.tiles, false)
    expect((await round(f)).tiles).toEqual(layout.tiles)
    await toDemo(f, [[0, 30]])
    const a = f.players[0]
    const target = b.targets[layout.target]
    // 꺾인 다음 칸에 동물이 있으면 경사판 직전 칸에서 멈춘다
    let pos = await expectMove(a, f.code, layout.tb, layout.positions, 0, 1, target)
    expect(pos[0]).toBe(layout.tiles.slopes[0].cell - 1)
    pos = await expectMove(a, f.code, layout.tb, pos, 1, layout.bDir, target)
    // 이제 끝없는 고리: 1024 안전장치에서 멈춘 칸이 TS 와 같다
    expect(slidePath(layout.tb, pos, 0, 1).looped).toBe(true)
    const startedAt = Date.now()
    pos = await expectMove(a, f.code, layout.tb, pos, 0, 1, target)
    expect(Date.now() - startedAt).toBeLessThan(5000)
    expect((await board(f)).positions).toEqual(pos)
  }, 30000)

  test("잘못된 타일은 invalid_puzzle: 눈더미 5개, 경사판 4개, 굴 3쌍, 타일끼리 이웃, 목표 칸 위, CENTER_RING 위, 시작 칸 위, 굴 한 칸만, kind 이상", async () => {
    const f = await room(1, false)
    const b = generateBoard(mulberry32(341))
    await start(f, b)
    const p = plan(b, null, [], mulberry32(41))
    const open = (tiles: unknown) => openTiled(f, 1, p.target, p.positions, null, tiles, false)

    // 다른 규칙을 모두 지키는 칸들(목표·가운데·둘레·시작 칸·서로 이웃 아님)
    const free: number[] = []
    const near = (x: number, y: number) => Math.abs((x % 16) - (y % 16)) + Math.abs(Math.floor(x / 16) - Math.floor(y / 16)) <= 1
    for (let c = 0; c < 256 && free.length < 11; c++) {
      if (b.targets.some((t) => t.cell === c) || CENTER.includes(c) || CENTER_RING.includes(c) || p.positions.includes(c)) continue
      if (free.some((x) => near(x, c))) continue
      free.push(c)
    }
    const slope = (cell: number) => ({ cell, color: 0, kind: "/" })
    const neighbour = free[0] % 16 < 15 ? free[0] + 1 : free[0] - 1

    const bad: unknown[] = [
      { snow: free.slice(0, 5), slopes: [], tunnels: [] },
      { snow: [], slopes: free.slice(0, 4).map(slope), tunnels: [] },
      { snow: [], slopes: [], tunnels: [[free[0], free[1]], [free[2], free[3]], [free[4], free[5]]] },
      { snow: [free[0], neighbour], slopes: [], tunnels: [] },
      { snow: [], slopes: [slope(free[0])], tunnels: [[neighbour, free[1]]] },
      { snow: [b.targets[0].cell], slopes: [], tunnels: [] },
      { snow: [CENTER_RING[0]], slopes: [], tunnels: [] },
      { snow: [CENTER[0]], slopes: [], tunnels: [] },
      { snow: [p.positions[0]], slopes: [], tunnels: [] },
      { snow: [], slopes: [], tunnels: [[free[0]]] },
      { snow: [], slopes: [{ cell: free[0], color: 0, kind: "|" }], tunnels: [] },
      { snow: [], slopes: [{ cell: free[0], color: 4, kind: "/" }], tunnels: [] },
      { snow: [], slopes: [{ cell: free[0], kind: "/" }], tunnels: [] },
      { snow: [free[0], free[0]], slopes: [], tunnels: [] },
      { snow: [], slopes: [slope(free[0])], tunnels: [[free[0], free[1]]] },
      { snow: [256], slopes: [], tunnels: [] },
      { snow: [1.5], slopes: [], tunnels: [] },
      { snow: free[0], slopes: [], tunnels: [] },
      [],
      null,
    ]
    for (const tiles of bad) await expect(open(tiles), JSON.stringify(tiles)).rejects.toThrow("invalid_puzzle")
    expect((await board(f)).round).toBeNull()

    // 최대 개수(4/3/2쌍)는 받는다. 경사판의 남는 필드는 버리고 정규형으로 저장
    const ok = {
      snow: free.slice(0, 4),
      slopes: [{ ...slope(free[4]), extra: 1 }, { cell: free[5], color: 3, kind: "\\" }, slope(free[6])],
      tunnels: [
        [free[7], free[8]],
        [free[9], free[10]],
      ],
    }
    await open(ok)
    expect((await round(f)).tiles).toEqual({ ...ok, slopes: [slope(free[4]), ok.slopes[1], ok.slopes[2]] })
  })

  test("타일을 반영한 해만 받는다: 타일 없는 보드 기준 해를 타일 라운드에 보내면 invalid_puzzle (그런 배치를 골라서)", async () => {
    let plainPairs: Pair[] = []
    const { b, p } = findTiled(351, (b, q) => {
      const plain = solve(b, q.positions, b.targets[q.target], { maxStates: 500_000 })
      if (!plain.moves || plain.moves.length === 0) return false
      if (isSolved(b.targets[q.target], applyMoves(q.tb, q.positions, plain.moves))) return false
      plainPairs = plain.moves.map((m) => [m.animal, m.dir] as Pair)
      return true
    })
    const f = await room(1, false)
    await start(f, b)
    await expect(openTiled(f, 1, p.target, p.positions, plainPairs, p.tiles, false)).rejects.toThrow("invalid_puzzle")
    // 타일을 반영한 최단 해는 받는다(같은 번호는 한 번 열리면 무시되므로 맨 마지막에 연다)
    await openTiled(f, 1, p.target, p.positions, p.pairs, p.tiles, false)
    expect((await hostView(f)).host.solution).toEqual(p.pairs)
  })

  test("보너스 라운드에서 최단 횟수로 성공하면 bonus_awarded true, score 2, bonuses 1", async () => {
    const { f, b, p } = await playingTiled(1, 361, { bonus: true })
    const a = f.players[0]
    expect(await round(f)).toMatchObject({ bonus: true, bonus_awarded: null })
    await toDemo(f, [[0, p.moves.length]])
    let pos = p.positions
    for (const m of p.moves) pos = await expectMove(a, f.code, p.tb, pos, m.animal, m.dir, b.targets[p.target])
    const shown = await board(f)
    expect(shown.round).toMatchObject({ phase: "result", outcome: "success", bonus: true, bonus_awarded: true, solution_len: p.moves.length })
    expect(shown.standings[0]).toMatchObject({ score: 2, bonuses: 1, rank: 1, targets: [p.target] })
  }, 30000)

  test("보너스 라운드에서 더 길게 성공하면 bonus_awarded false, score 1", async () => {
    // 한 번 돌아간 뒤 최단 해로 가면 전체가 최단보다 긴 배치를 고른다
    let detour: { first: { animal: number; dir: Dir }; rest: { animal: number; dir: Dir }[] } | null = null
    const { f, p, tb, target } = await playingTiled(1, 371, {
      bonus: true,
      ok: (bb, q) => {
        const t = bb.targets[q.target]
        for (let animal = 0; animal < 4; animal++) {
          for (const dir of [0, 1, 2, 3] as Dir[]) {
            const pos1 = withMove(q.tb, q.positions, { animal, dir })
            if (pos1[animal] === q.positions[animal] || isSolved(t, pos1)) continue
            const rest = solve(q.tb, pos1, t, { maxStates: 200_000 }).moves
            if (rest && 1 + rest.length > q.moves.length && 1 + rest.length <= 30) {
              detour = { first: { animal, dir }, rest }
              return true
            }
          }
        }
        return false
      },
    })
    const a = f.players[0]
    await toDemo(f, [[0, 30]])
    const d = detour!
    let pos = p.positions
    for (const m of [d.first, ...d.rest]) pos = await expectMove(a, f.code, tb, pos, m.animal, m.dir, target)
    const shown = await board(f)
    expect(shown.round).toMatchObject({ outcome: "success", bonus: true, bonus_awarded: false })
    expect(shown.round!.demo!.moves.length).toBeGreaterThan(p.moves.length)
    expect(shown.standings[0]).toMatchObject({ score: 1, bonuses: 0, targets: [p.target] })
  }, 40000)

  test("보너스 꺼진 라운드에서 최단 횟수 성공은 보너스 없음", async () => {
    const { f, p, tb, target } = await playingTiled(1, 381, { bonus: false })
    const a = f.players[0]
    await toDemo(f, [[0, p.moves.length]])
    let pos = p.positions
    for (const m of p.moves) pos = await expectMove(a, f.code, tb, pos, m.animal, m.dir, target)
    const shown = await board(f)
    expect(shown.round).toMatchObject({ outcome: "success", bonus: false, bonus_awarded: false })
    expect(shown.standings[0]).toMatchObject({ score: 1, bonuses: 0 })
  }, 30000)

  test("최단 해가 null 인 보너스 라운드 성공은 보너스 없음", async () => {
    const { f, p, tb, target } = await playingTiled(1, 391, { bonus: true, solution: "null" })
    const a = f.players[0]
    await toDemo(f, [[0, p.moves.length]])
    let pos = p.positions
    for (const m of p.moves) pos = await expectMove(a, f.code, tb, pos, m.animal, m.dir, target)
    const shown = await board(f)
    expect(shown.round).toMatchObject({ outcome: "success", bonus: true, bonus_awarded: false, solution: null, solution_exceeded: true })
    expect(shown.standings[0]).toMatchObject({ score: 1, bonuses: 0 })
  }, 30000)

  test("모두 실패 시 다음 위치 = 타일 반영한 최적해 끝 위치", async () => {
    // 타일을 빼고 적용하면 끝 위치가 달라지는 배치를 골라 타일 반영 여부를 가린다
    const { f, b, p, tb } = await playingTiled(1, 401, {
      ok: (bb, q) => !sameCells(applyMoves(bb, q.positions, q.moves), applyMoves(q.tb, q.positions, q.moves)),
    })
    await toDemo(f, [[0, 5]])
    expect(await giveUp(f.players[0], f.code)).toEqual({ ok: true })
    const end = applyMoves(tb, p.positions, p.moves)
    expect(end).not.toEqual(applyMoves(b, p.positions, p.moves))
    const shown = await board(f)
    expect(shown.round).toMatchObject({ phase: "result", outcome: "none", final_positions: end, bonus_awarded: null })
    expect(shown.positions).toEqual(end)
  }, 30000)
})
