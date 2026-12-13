// 얼음판 대소동(게임 ice) 통합 테스트: 테이블·시작·라운드 열기·넘기기·조회. 원격 Supabase 에 실제 익명 사용자와 방을 만든다(방은 끝나면 닫힌다).
import type { SupabaseClient } from "@supabase/supabase-js"
import { describe, expect, test } from "vitest"
import { mulberry32 } from "@/lib/game/cube-count"
import { CENTER, applyMoves, generateBoard, planRound, type Board as Engine, type Positions } from "@/lib/game/ice-slide"
import { solve } from "@/lib/game/ice-slide-solver"
import { newAnonClient, rpc } from "../buzzer/helpers"
import { createPartyRoom } from "./helpers"

type Created = { code: string; host_secret: string; display_key: string }
type Fx = { code: string; host: SupabaseClient; display: SupabaseClient; players: SupabaseClient[] }
type Pair = [number, number]
type Round = {
  number: number
  target: number
  start_positions: number[]
  phase: string
  remaining_ms: number | null
  ready_ms: number | null
  bids: unknown[]
  demo: unknown
  outcome: string | null
  winner_id: string | null
  final_positions: number[] | null
  solution: Pair[] | null
  solution_len: number | null
  solution_exceeded: boolean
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
  standings: { id: string; name: string; score: number; rank: number; targets: number[] }[]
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
const openRound = (f: Fx, number: number, target: number, positions: Positions, solution: Pair[] | null) =>
  rpc(f.host, "ice_open_round", { p_code: f.code, p_number: number, p_target: target, p_positions: positions, p_solution: solution })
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
      rpc(f.host, "ice_open_round", { p_code: f.code, p_number: 1, p_target: target, p_positions: positions, p_solution: solution })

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
