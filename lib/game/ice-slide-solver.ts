// 얼음판 대소동: 최단 해 너비 우선 탐색 (진행자 브라우저의 웹 워커에서 실행)

import {
  ANIMAL_COUNT,
  CELLS,
  DEFLECT,
  NO_TILES,
  SIZE,
  SLIDE_STEP_LIMIT,
  SOLVE_MAX_DEPTH,
  SOLVE_MAX_STATES,
  blocked,
  isSolved,
  type Board,
  type Dir,
  type Move,
  type Positions,
  type Target,
} from "./ice-slide"

/** null = 상한 안에서 못 찾음 ("12번 넘게") */
export type SolveResult = { moves: Move[] } | { moves: null }

const STEP = [-SIZE, 1, SIZE, -1]

/** 칸·방향마다 벽에만 막혔을 때 멈추는 칸 (index = cell * 4 + dir) */
export function slideTable(board: Board): Uint8Array {
  const table = new Uint8Array(CELLS * 4)
  for (let cell = 0; cell < CELLS; cell++) {
    for (let dir = 0; dir < 4; dir++) {
      const bit = 1 << dir
      let c = cell
      // 가장자리에는 항상 벽이 있으므로 보드 밖으로 나가지 않는다
      while (!(board.walls[c] & bit)) c += STEP[dir]
      table[cell * 4 + dir] = c
    }
  }
  return table
}

/** slide와 같은 결과: 벽 멈춤 칸과 경로 위 가장 가까운 다른 동물 바로 앞 중 가까운 쪽 */
export function fastSlide(table: Uint8Array, positions: ArrayLike<number>, animal: number, dir: number): number {
  const from = positions[animal]
  let stop = table[from * 4 + dir]
  for (let i = 0; i < positions.length; i++) {
    if (i === animal) continue
    const q = positions[i]
    if (dir === 0) {
      if ((q & 15) === (from & 15) && q < from && q >= stop) stop = q + SIZE
    } else if (dir === 2) {
      if ((q & 15) === (from & 15) && q > from && q <= stop) stop = q - SIZE
    } else if (dir === 1) {
      if (q >> 4 === from >> 4 && q > from && q <= stop) stop = q - 1
    } else {
      if (q >> 4 === from >> 4 && q < from && q >= stop) stop = q + 1
    }
  }
  return stop
}

/** 타일이 하나라도 있는 보드인가 (없으면 slideTable·fastSlide 그대로) */
function hasTiles(board: Board): boolean {
  const t = board.tiles
  return !!t && t.snow.length + t.slopes.length + t.tunnels.length > 0
}

/**
 * 타일 보드의 미끄러짐 표. 칸·방향·색(index = (cell * 4 + dir) * 4 + color)마다
 * 혼자 미끄러질 때 slidePath 가 하는 점유 검사를 순서대로 적어 둔다:
 * cells[i] 에 다른 동물이 있으면 stops[i] 에서 멈춘다 (경사판 꺾인 다음 칸 → 경사판 직전 칸,
 * 굴 출구 → 입구 직전 칸 포함). 아무 검사에도 안 걸리면 end.
 * 다른 동물이 있어도 첫 걸림 전까지는 혼자일 때와 똑같이 움직이므로 결과가 slide 와 같다.
 * 같은 칸은 처음 검사만 남기고, 출발 칸(자기 자리)은 빼 둔다.
 */
export type PathTable = { start: Uint32Array; len: Uint16Array; end: Uint8Array; cells: Uint8Array; stops: Uint8Array }

/** slopeKind 번호(0 = "/", 1 = "\\")별 꺾임표 */
const DEFLECT_BY_KIND = [DEFLECT["/"], DEFLECT["\\"]]

export function pathTable(board: Board): PathTable {
  const walls = board.walls
  const tiles = board.tiles ?? NO_TILES
  const snow = new Uint8Array(CELLS)
  const slopeKind = new Int8Array(CELLS).fill(-1)
  const slopeColor = new Int8Array(CELLS)
  const tunnelExit = new Int16Array(CELLS).fill(-1)
  for (const c of tiles.snow) snow[c] = 1
  // slidePath 의 find 처럼 같은 칸이 겹치면 앞의 것
  for (const s of tiles.slopes) {
    if (slopeKind[s.cell] >= 0) continue
    slopeKind[s.cell] = s.kind === "/" ? 0 : 1
    slopeColor[s.cell] = s.color
  }
  for (const [a, b] of tiles.tunnels) {
    if (tunnelExit[a] < 0) tunnelExit[a] = b
    if (tunnelExit[b] < 0) tunnelExit[b] = a
  }

  const count = CELLS * 4 * ANIMAL_COUNT
  const start = new Uint32Array(count)
  const len = new Uint16Array(count)
  const end = new Uint8Array(count)
  const cells: number[] = []
  const stops: number[] = []
  const seenAt = new Uint16Array(CELLS) // 이 경로에서 이미 적은 칸 (p + 1)

  for (let from = 0; from < CELLS; from++) {
    for (let dir = 0; dir < 4; dir++) {
      for (let color = 0; color < ANIMAL_COUNT; color++) {
        const p = (from * 4 + dir) * ANIMAL_COUNT + color
        const mark = p + 1
        start[p] = cells.length
        const check = (cell: number, stop: number) => {
          if (cell === from || seenAt[cell] === mark) return
          seenAt[cell] = mark
          cells.push(cell)
          stops.push(stop)
        }
        // slidePath 와 같은 순서: 벽 → 점유 → 눈더미 → 다른 색 경사판 → 굴 → 한 칸
        let c = from
        let d = dir as Dir
        let steps = 0
        for (; steps < SLIDE_STEP_LIMIT; steps++) {
          if (blocked(walls, c, d)) break
          const n = c + STEP[d]
          check(n, c)
          if (snow[n]) {
            c = n
            break
          }
          if (slopeKind[n] >= 0 && slopeColor[n] !== color) {
            const d2 = DEFLECT_BY_KIND[slopeKind[n]][d]
            if (blocked(walls, n, d2)) break
            check(n + STEP[d2], c)
            c = n
            d = d2
            continue
          }
          const exit = tunnelExit[n]
          if (exit >= 0) {
            check(exit, c)
            c = exit
            continue
          }
          c = n
        }
        end[p] = c
        len[p] = cells.length - start[p]
      }
    }
  }
  return { start, len, end, cells: Uint8Array.from(cells), stops: Uint8Array.from(stops) }
}

/** 타일 보드에서 slide 와 같은 결과 (pathTable 기반) */
export function pathSlide(table: PathTable, positions: ArrayLike<number>, animal: number, dir: number): number {
  const p = (positions[animal] * 4 + dir) * ANIMAL_COUNT + animal
  const { cells, stops } = table
  const s = table.start[p]
  const e = s + table.len[p]
  for (let i = s; i < e; i++) {
    const c = cells[i]
    for (let j = 0; j < positions.length; j++) {
      if (j !== animal && positions[j] === c) return stops[i]
    }
  }
  return table.end[p]
}

const HASH_MUL = 0x9e3779b1

/**
 * 가장 짧은 이동 순서를 찾는다.
 * 방문 키는 정규화한다: 색 목표면 목표 동물 위치 + 나머지 셋 정렬, 무지개면 넷 모두 정렬.
 * 큐에는 실제 위치(동물 순서 유지)를 두어 경로를 그대로 되짚는다.
 */
export function solve(
  board: Board,
  positions: Positions,
  target: Target,
  limits: { maxDepth?: number; maxStates?: number } = {},
): SolveResult {
  if (isSolved(target, positions)) return { moves: [] }
  const maxDepth = limits.maxDepth ?? SOLVE_MAX_DEPTH
  const maxStates = limits.maxStates ?? SOLVE_MAX_STATES
  if (maxDepth < 1) return { moves: null }

  const tiled = hasTiles(board)
  const table = tiled ? null : slideTable(board)
  const paths = tiled ? pathTable(board) : null
  const color = target.color
  const goal = target.cell

  // 큐: 실제 위치(8비트 × 4, 동물 0이 가장 낮은 바이트), 부모 인덱스, 이동(animal * 4 + dir)
  let cap = Math.min(1 << 16, maxStates + 1)
  let qPos = new Uint32Array(cap)
  let qParent = new Int32Array(cap)
  let qMove = new Uint8Array(cap)

  // 방문 집합: 열린 주소 해시 (키 0은 빈 칸; 서로 다른 네 칸을 묶은 키는 0이 될 수 없다)
  let hashBits = 16
  let hash = new Uint32Array(1 << hashBits)
  let visited = 0

  const keyOf = (a: number, b: number, c: number, d: number): number => {
    let t: number
    if (color === null) {
      // 넷 정렬 (정렬망)
      if (a > b) { t = a; a = b; b = t }
      if (c > d) { t = c; c = d; d = t }
      if (a > c) { t = a; a = c; c = t }
      if (b > d) { t = b; b = d; d = t }
      if (b > c) { t = b; b = c; c = t }
      return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
    }
    // a = 목표 동물, b·c·d 정렬
    if (b > c) { t = b; b = c; c = t }
    if (c > d) { t = c; c = d; d = t }
    if (b > c) { t = b; b = c; c = t }
    return ((a << 24) | (b << 16) | (c << 8) | d) >>> 0
  }

  /** 처음 보는 키면 넣고 true */
  const insert = (key: number): boolean => {
    const mask = (1 << hashBits) - 1
    let i = Math.imul(key, HASH_MUL) >>> (32 - hashBits)
    for (;;) {
      const k = hash[i]
      if (k === 0) {
        hash[i] = key
        visited++
        return true
      }
      if (k === key) return false
      i = (i + 1) & mask
    }
  }

  const growHash = () => {
    const old = hash
    hashBits++
    hash = new Uint32Array(1 << hashBits)
    const mask = (1 << hashBits) - 1
    for (let j = 0; j < old.length; j++) {
      const key = old[j]
      if (key === 0) continue
      let i = Math.imul(key, HASH_MUL) >>> (32 - hashBits)
      while (hash[i] !== 0) i = (i + 1) & mask
      hash[i] = key
    }
  }

  const growQueue = () => {
    cap = Math.min(cap * 2, maxStates + 1)
    const p = new Uint32Array(cap)
    p.set(qPos)
    qPos = p
    const par = new Int32Array(cap)
    par.set(qParent)
    qParent = par
    const mv = new Uint8Array(cap)
    mv.set(qMove)
    qMove = mv
  }

  const pack = (p: ArrayLike<number>) => (p[0] | (p[1] << 8) | (p[2] << 16) | (p[3] << 24)) >>> 0

  const cur = new Uint8Array(ANIMAL_COUNT)
  const plainKey = (p: Uint8Array) =>
    color === null
      ? keyOf(p[0], p[1], p[2], p[3])
      : keyOf(
          p[color],
          p[color === 0 ? 1 : 0],
          p[color <= 1 ? 2 : 1],
          p[color <= 2 ? 3 : 2],
        )

  // 경사판은 제 색에게만 평범한 칸이라, 경사판이 있으면 동물을 맞바꾼 상태가 같은 상태가 아니다.
  // 어느 경사판 색도 아닌 동물(모든 경사판에서 꺾임)끼리만 맞바꿀 수 있다: 그 자리 값만 정렬하고
  // 나머지(색 목표면 목표 동물 포함)는 제자리에 둔다.
  const slopeColors = new Set((board.tiles?.slopes ?? []).map((s) => s.color))
  const swap =
    slopeColors.size === 0
      ? null
      : Array.from({ length: ANIMAL_COUNT }, (_, a) => a).filter((a) => a !== color && !slopeColors.has(a))
  const scratch = new Uint8Array(ANIMAL_COUNT)
  const slopeKey = (p: Uint8Array): number => {
    scratch.set(p)
    const sw = swap!
    for (let i = 1; i < sw.length; i++) {
      const v = scratch[sw[i]]
      let j = i - 1
      while (j >= 0 && scratch[sw[j]] > v) {
        scratch[sw[j + 1]] = scratch[sw[j]]
        j--
      }
      scratch[sw[j + 1]] = v
    }
    return pack(scratch)
  }
  const normKey = swap ? slopeKey : plainKey

  const path = (parent: number, move: number): Move[] => {
    const moves: Move[] = [{ animal: move >> 2, dir: (move & 3) as Dir }]
    for (let i = parent; i > 0; i = qParent[i]) {
      moves.push({ animal: qMove[i] >> 2, dir: (qMove[i] & 3) as Dir })
    }
    return moves.reverse()
  }

  for (let i = 0; i < ANIMAL_COUNT; i++) cur[i] = positions[i]
  qPos[0] = pack(cur)
  qParent[0] = -1
  insert(normKey(cur))
  let tail = 1

  let head = 0
  let levelEnd = 1 // 현재 깊이의 마지막 인덱스 + 1
  let depth = 0 // head가 가리키는 상태의 깊이
  while (head < tail) {
    if (head === levelEnd) {
      depth++
      levelEnd = tail
    }
    if (depth >= maxDepth) return { moves: null }
    const s = qPos[head]
    cur[0] = s & 255
    cur[1] = (s >>> 8) & 255
    cur[2] = (s >>> 16) & 255
    cur[3] = s >>> 24

    for (let animal = 0; animal < ANIMAL_COUNT; animal++) {
      const from = cur[animal]
      for (let dir = 0; dir < 4; dir++) {
        const to = table ? fastSlide(table, cur, animal, dir) : pathSlide(paths!, cur, animal, dir)
        if (to === from) continue
        if (to === goal && (color === null || color === animal)) return { moves: path(head, animal * 4 + dir) }

        cur[animal] = to
        const key = normKey(cur)
        const packed = pack(cur)
        cur[animal] = from
        if (!insert(key)) continue
        if (visited > maxStates) return { moves: null }
        if (visited * 2 > 1 << hashBits) growHash()
        if (tail === cap) growQueue()
        qPos[tail] = packed
        qParent[tail] = head
        qMove[tail] = animal * 4 + dir
        tail++
      }
    }
    head++
  }
  return { moves: null }
}
