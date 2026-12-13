// 얼음판 대소동: 최단 해 너비 우선 탐색 (진행자 브라우저의 웹 워커에서 실행)

import {
  ANIMAL_COUNT,
  CELLS,
  SIZE,
  SOLVE_MAX_DEPTH,
  SOLVE_MAX_STATES,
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

  const table = slideTable(board)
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
  const normKey = (p: Uint8Array) =>
    color === null
      ? keyOf(p[0], p[1], p[2], p[3])
      : keyOf(
          p[color],
          p[color === 0 ? 1 : 0],
          p[color <= 1 ? 2 : 1],
          p[color <= 2 ? 3 : 2],
        )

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
        const to = fastSlide(table, cur, animal, dir)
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
