// 얼음판 대소동: 리코셰 로봇식 퍼즐의 순수 엔진 (미끄러짐, 보드 생성, 목표 뽑기)

export const SIZE = 16
export const CELLS = SIZE * SIZE
export const ANIMAL_COUNT = 4
/** 가운데 막힌 2×2 칸 */
export const CENTER: readonly number[] = [119, 120, 135, 136]

/** 벽 비트 */
export const WALL = { up: 1, right: 2, down: 4, left: 8 } as const
/** 방향: 0 위, 1 오른쪽, 2 아래, 3 왼쪽 */
export type Dir = 0 | 1 | 2 | 3

export const BID_SECS = 60
export const DEMO_SECS = 60
export const READY_SECS = 3
export const BID_MIN = 1
export const BID_MAX = 30
export const TARGET_COUNTS = [8, 12, 17] as const
export const SOLVE_MAX_DEPTH = 12
export const SOLVE_MAX_STATES = 3_000_000

export type PositionMode = "carry" | "random"
export type Target = { cell: number; color: number | null; shape: number | null }
export type Board = { walls: number[]; targets: Target[] }
export type Positions = number[]
export type Move = { animal: number; dir: Dir }

type Rng = () => number

const DX = [0, 1, 0, -1]
const DY = [-1, 0, 1, 0]
const DIRS: Dir[] = [0, 1, 2, 3]

const inBoard = (x: number, y: number) => x >= 0 && x < SIZE && y >= 0 && y < SIZE

/** 한 칸에서 dir 방향으로 미끄러진 동물의 도착 칸 (다른 동물은 장애물) */
export function slide(board: Board, positions: Positions, animal: number, dir: Dir): number {
  let cell = positions[animal]
  const bit = 1 << dir
  for (;;) {
    if (board.walls[cell] & bit) return cell
    const x = (cell % SIZE) + DX[dir]
    const y = Math.floor(cell / SIZE) + DY[dir]
    if (!inBoard(x, y)) return cell
    const next = y * SIZE + x
    for (let i = 0; i < positions.length; i++) {
      if (i !== animal && positions[i] === next) return cell
    }
    cell = next
  }
}

/** 이동 뒤의 위치. 제자리면 null */
export function applyMove(board: Board, positions: Positions, move: Move): Positions | null {
  const to = slide(board, positions, move.animal, move.dir)
  if (to === positions[move.animal]) return null
  const next = positions.slice()
  next[move.animal] = to
  return next
}

/** 여러 이동을 차례로 적용 (제자리 이동은 건너뜀) */
export function applyMoves(board: Board, positions: Positions, moves: Move[]): Positions {
  let cur = positions
  for (const m of moves) cur = applyMove(board, cur, m) ?? cur
  return cur
}

export function isSolved(target: Target, positions: Positions): boolean {
  if (target.color === null) return positions.some((p) => p === target.cell)
  return positions[target.color] === target.cell
}

/** 이미 서 있거나 한 번 이동으로 닿는가 */
export function reachesWithin1(board: Board, positions: Positions, target: Target): boolean {
  if (isSolved(target, positions)) return true
  const animals =
    target.color === null ? Array.from({ length: ANIMAL_COUNT }, (_, i) => i) : [target.color]
  for (const animal of animals) {
    for (const dir of DIRS) {
      if (slide(board, positions, animal, dir) === target.cell) return true
    }
  }
  return false
}

function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

const randInt = (rng: Rng, min: number, max: number) => min + Math.floor(rng() * (max - min + 1))

/** 벽을 양쪽 칸에 기록 */
function addWall(walls: number[], cell: number, dir: Dir) {
  walls[cell] |= 1 << dir
  const x = (cell % SIZE) + DX[dir]
  const y = Math.floor(cell / SIZE) + DY[dir]
  if (inBoard(x, y)) walls[y * SIZE + x] |= 1 << ((dir + 2) % 4)
}

function tryGenerate(rng: Rng): Board | null {
  const walls = new Array<number>(CELLS).fill(0)
  // 가장자리
  for (let i = 0; i < SIZE; i++) {
    addWall(walls, i, 0)
    addWall(walls, (SIZE - 1) * SIZE + i, 2)
    addWall(walls, i * SIZE, 3)
    addWall(walls, i * SIZE + SIZE - 1, 1)
  }
  // 가운데 둘레 (가운데 칸 자체에도 네 벽)
  for (const c of CENTER) for (const d of DIRS) addWall(walls, c, d)

  // 사분면마다 가장자리에서 튀어나온 짧은 벽 (가로 변 1개, 세로 변 1개)
  for (const right of [false, true]) {
    for (const bottom of [false, true]) {
      // 가로 변(위 또는 아래)
      const u = randInt(rng, 1, 5)
      const x = right ? SIZE - 1 - u : u
      addWall(walls, (bottom ? SIZE - 1 : 0) * SIZE + x, right ? 3 : 1)
      // 세로 변(왼쪽 또는 오른쪽)
      const v = randInt(rng, 1, 5)
      const y = bottom ? SIZE - 1 - v : v
      addWall(walls, y * SIZE + (right ? SIZE - 1 : 0), bottom ? 0 : 2)
    }
  }

  // 목표 배정: 색·모양 16개 + 무지개 1개
  const kinds: { color: number | null; shape: number | null }[] = []
  for (let c = 0; c < 4; c++) for (let s = 0; s < 4; s++) kinds.push({ color: c, shape: s })
  shuffle(kinds, rng)

  const extraQuadrant = randInt(rng, 0, 3)
  const targets: Target[] = []
  const centerNeighbors = new Set<number>()
  for (const c of CENTER) {
    for (const d of DIRS) {
      const x = (c % SIZE) + DX[d]
      const y = Math.floor(c / SIZE) + DY[d]
      if (inBoard(x, y)) centerNeighbors.add(y * SIZE + x)
    }
  }
  const corners: [Dir, Dir][] = [
    [0, 1],
    [1, 2],
    [2, 3],
    [3, 0],
  ]
  let k = 0
  for (let q = 0; q < 4; q++) {
    const x0 = q % 2 === 0 ? 0 : SIZE / 2
    const y0 = q < 2 ? 0 : SIZE / 2
    const need = q === extraQuadrant ? 5 : 4
    for (let n = 0; n < need; n++) {
      let placed = false
      for (let attempt = 0; attempt < 300 && !placed; attempt++) {
        const cell = (y0 + randInt(rng, 0, SIZE / 2 - 1)) * SIZE + x0 + randInt(rng, 0, SIZE / 2 - 1)
        if (walls[cell] !== 0 || CENTER.includes(cell) || centerNeighbors.has(cell)) continue
        const cx = cell % SIZE
        const cy = Math.floor(cell / SIZE)
        if (targets.some((t) => Math.abs((t.cell % SIZE) - cx) + Math.abs(Math.floor(t.cell / SIZE) - cy) <= 1)) {
          continue
        }
        const [d1, d2] = corners[randInt(rng, 0, 3)]
        addWall(walls, cell, d1)
        addWall(walls, cell, d2)
        targets.push({ cell, ...(need === 5 && n === 4 ? { color: null, shape: null } : kinds[k++]) })
        placed = true
      }
      if (!placed) return null
    }
  }
  return { walls, targets: shuffle(targets, rng) }
}

export function generateBoard(rng: Rng = Math.random): Board {
  for (let i = 0; i < 50; i++) {
    const b = tryGenerate(rng)
    if (b) return b
  }
  throw new Error("얼음판 생성 실패")
}

/** 서로 다르고 가운데가 아닌 칸 4개 */
export function randomPositions(rng: Rng = Math.random): Positions {
  const cells: number[] = []
  while (cells.length < ANIMAL_COUNT) {
    const c = Math.floor(rng() * CELLS)
    if (CENTER.includes(c) || cells.includes(c)) continue
    cells.push(c)
  }
  return cells
}

/** 라운드 목표와 시작 배치를 정한다 */
export function planRound(
  board: Board,
  input: { positions: Positions | null; mode: PositionMode; used: number[] },
  rng: Rng = Math.random,
): { target: number; positions: Positions } {
  let positions =
    input.mode === "random" || input.positions === null ? randomPositions(rng) : input.positions
  const unused = board.targets.map((_, i) => i).filter((i) => !input.used.includes(i))
  const pool = unused.length > 0 ? unused : board.targets.map((_, i) => i)
  const pick = (list: number[]) => list[Math.floor(rng() * list.length)]

  for (let attempt = 0; attempt < 20; attempt++) {
    const far = pool.filter((i) => !reachesWithin1(board, positions, board.targets[i]))
    if (far.length > 0) return { target: pick(far), positions }
    const notStanding = pool.filter((i) => !isSolved(board.targets[i], positions))
    if (notStanding.length > 0) return { target: pick(notStanding), positions }
    positions = randomPositions(rng)
  }
  return { target: pool[0], positions }
}
