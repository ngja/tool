// 얼음판 대소동: 리코셰 로봇식 퍼즐의 순수 엔진 (미끄러짐, 보드 생성, 목표 뽑기)

export const SIZE = 16
export const CELLS = SIZE * SIZE
export const ANIMAL_COUNT = 4
/** 가운데 막힌 2×2 칸 */
export const CENTER: readonly number[] = [119, 120, 135, 136]
/** 가운데 둘레 12칸 (타일을 놓지 않음) */
export const CENTER_RING: readonly number[] = [102, 103, 104, 105, 118, 121, 134, 137, 150, 151, 152, 153]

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
export type Board = { walls: number[]; targets: Target[]; tiles?: Tiles }
export type Positions = number[]
export type Move = { animal: number; dir: Dir }

/** 썰매 경사판: color 와 같은 색 동물에게는 평범한 칸 */
export type Slope = { cell: number; color: number; kind: "/" | "\\" }
/** 특수 타일. tunnels 는 같은 쌍끼리만 이어진 굴 두 칸 */
export type Tiles = { snow: number[]; slopes: Slope[]; tunnels: [number, number][] }
/** 타일 개수 (tunnel = 쌍 수) */
export type TileCounts = { snow: number; slope: number; tunnel: number }

export const NO_TILES: Tiles = { snow: [], slopes: [], tunnels: [] }
export const NO_COUNTS: TileCounts = { snow: 0, slope: 0, tunnel: 0 }
export const TILE_MAX: TileCounts = { snow: 4, slope: 3, tunnel: 2 }
/** 한 번 이동의 진행 칸 수 안전장치 (SQL 과 같음) */
export const SLIDE_STEP_LIMIT = 1024

/** 미끄러지며 지난 특수 칸: 경사판(꺾임)·굴 입구는 teleport false, 굴 출구는 true */
export type Waypoint = { cell: number; teleport: boolean }

type Rng = () => number

const DX = [0, 1, 0, -1]
const DY = [-1, 0, 1, 0]
const DIRS: Dir[] = [0, 1, 2, 3]
const STEP = [-SIZE, 1, SIZE, -1]
/** 경사판에서 꺾인 방향: DEFLECT[kind][들어온 방향] */
export const DEFLECT: Readonly<Record<Slope["kind"], readonly Dir[]>> = { "/": [1, 0, 3, 2], "\\": [3, 2, 1, 0] }

const inBoard = (x: number, y: number) => x >= 0 && x < SIZE && y >= 0 && y < SIZE

/** cell 에서 dir 쪽이 벽이거나 판 밖인가 */
export function blocked(walls: number[], cell: number, dir: Dir): boolean {
  if (walls[cell] & (1 << dir)) return true
  return !inBoard((cell % SIZE) + DX[dir], Math.floor(cell / SIZE) + DY[dir])
}

/**
 * 한 번 이동의 경로. 벽·다른 동물에 막힐 때까지 미끄러지되 들어가는 칸에 따라
 * 눈더미는 멈춤, 다른 색 경사판은 꺾임, 굴은 같은 쌍의 반대쪽으로 옮겨 계속.
 * 검사 순서는 최단 해 탐색·SQL `_ice_slide` 와 같아야 한다.
 */
export function slidePath(
  board: Board,
  positions: Positions,
  animal: number,
  dir: Dir,
): { end: number; waypoints: Waypoint[]; looped: boolean } {
  const walls = board.walls
  const tiles = board.tiles ?? NO_TILES
  const occupied = (cell: number) => {
    for (let i = 0; i < positions.length; i++) if (i !== animal && positions[i] === cell) return true
    return false
  }
  let c = positions[animal]
  let d = dir
  const waypoints: Waypoint[] = []
  for (let steps = 0; steps < SLIDE_STEP_LIMIT; steps++) {
    if (blocked(walls, c, d)) return { end: c, waypoints, looped: false }
    const n = c + STEP[d]
    if (occupied(n)) return { end: c, waypoints, looped: false }
    if (tiles.snow.includes(n)) return { end: n, waypoints, looped: false }
    const slope = tiles.slopes.find((s) => s.cell === n)
    if (slope && slope.color !== animal) {
      const d2 = DEFLECT[slope.kind][d]
      if (blocked(walls, n, d2) || occupied(n + STEP[d2])) return { end: c, waypoints, looped: false }
      waypoints.push({ cell: n, teleport: false })
      c = n
      d = d2
      continue
    }
    const pair = tiles.tunnels.find((t) => t[0] === n || t[1] === n)
    if (pair) {
      const exit = pair[0] === n ? pair[1] : pair[0]
      if (occupied(exit)) return { end: c, waypoints, looped: false }
      waypoints.push({ cell: n, teleport: false }, { cell: exit, teleport: true })
      c = exit
      continue
    }
    c = n
  }
  return { end: c, waypoints, looped: true }
}

/** 한 칸에서 dir 방향으로 미끄러진 동물의 도착 칸 (다른 동물은 장애물, board.tiles 반영) */
export function slide(board: Board, positions: Positions, animal: number, dir: Dir): number {
  return slidePath(board, positions, animal, dir).end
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

const clampCount = (n: number, max: number) => Math.max(0, Math.min(max, Math.floor(n)))

/** 혼자 미끄러지는 어떤 동물이 어떤 칸·방향에서 출발해도 끝없이 돌지 않는가 */
function loopFree(board: Board): boolean {
  for (let color = 0; color < ANIMAL_COUNT; color++) {
    const pos: Positions = [-1, -1, -1, -1]
    for (let c = 0; c < CELLS; c++) {
      if (CENTER.includes(c)) continue
      pos[color] = c
      for (const d of DIRS) if (slidePath(board, pos, color, d).looped) return false
    }
  }
  return true
}

/** 허용 칸에서 타일을 한 번 뽑는다. 칸이 모자라면 놓을 수 있는 만큼만 */
function drawTiles(blockedCells: Set<number>, counts: TileCounts, rng: Rng): Tiles {
  const taken = new Set(blockedCells)
  const take = (): number | null => {
    const free: number[] = []
    for (let c = 0; c < CELLS; c++) if (!taken.has(c)) free.push(c)
    if (free.length === 0) return null
    const cell = free[Math.floor(rng() * free.length)]
    taken.add(cell)
    for (const d of DIRS) {
      const x = (cell % SIZE) + DX[d]
      const y = Math.floor(cell / SIZE) + DY[d]
      if (inBoard(x, y)) taken.add(y * SIZE + x)
    }
    return cell
  }
  const tiles: Tiles = { snow: [], slopes: [], tunnels: [] }
  for (let i = 0; i < counts.snow; i++) {
    const c = take()
    if (c === null) return tiles
    tiles.snow.push(c)
  }
  for (let i = 0; i < counts.slope; i++) {
    const c = take()
    if (c === null) return tiles
    tiles.slopes.push({ cell: c, color: Math.floor(rng() * ANIMAL_COUNT), kind: rng() < 0.5 ? "/" : "\\" })
  }
  for (let i = 0; i < counts.tunnel; i++) {
    const a = take()
    const b = a === null ? null : take()
    if (a === null || b === null) return tiles
    tiles.tunnels.push([a, b])
  }
  return tiles
}

/**
 * 라운드 특수 타일 배치. 목표·가운데·가운데 둘레·시작 칸·다른 타일과 그 상하좌우 이웃에는 놓지 않는다.
 * 경사판·굴이 끝없는 고리를 만들면 다시 뽑고(50번), 그래도 안 되면 경사판과 굴을 번갈아 하나씩 줄인다.
 */
export function generateTiles(
  board: Board,
  positions: Positions,
  counts: TileCounts,
  rng: Rng = Math.random,
): Tiles {
  const want: TileCounts = {
    snow: clampCount(counts.snow, TILE_MAX.snow),
    slope: clampCount(counts.slope, TILE_MAX.slope),
    tunnel: clampCount(counts.tunnel, TILE_MAX.tunnel),
  }
  if (want.snow + want.slope + want.tunnel === 0) return { snow: [], slopes: [], tunnels: [] }
  const blockedCells = new Set<number>([
    ...board.targets.map((t) => t.cell),
    ...CENTER,
    ...CENTER_RING,
    ...positions,
  ])
  let cutSlope = true
  for (;;) {
    for (let attempt = 0; attempt < 50; attempt++) {
      const tiles = drawTiles(blockedCells, want, rng)
      if (tiles.slopes.length + tiles.tunnels.length === 0) return tiles
      if (loopFree({ ...board, tiles })) return tiles
    }
    // 경사판 → 굴 순으로 번갈아 하나씩 줄인다 (눈더미는 고리를 만들지 않으므로 그대로)
    if ((cutSlope && want.slope > 0) || want.tunnel === 0) want.slope--
    else want.tunnel--
    cutSlope = !cutSlope
  }
}

/** 라운드 목표와 시작 배치·특수 타일을 정한다 (배치 → 타일 → 목표) */
export function planRound(
  board: Board,
  input: { positions: Positions | null; mode: PositionMode; used: number[]; counts?: TileCounts },
  rng: Rng = Math.random,
): { target: number; positions: Positions; tiles: Tiles } {
  const makeTiles = (p: Positions): Tiles =>
    input.counts ? generateTiles(board, p, input.counts, rng) : NO_TILES
  let positions =
    input.mode === "random" || input.positions === null ? randomPositions(rng) : input.positions
  let tiles = makeTiles(positions)
  const unused = board.targets.map((_, i) => i).filter((i) => !input.used.includes(i))
  const pool = unused.length > 0 ? unused : board.targets.map((_, i) => i)
  const pick = (list: number[]) => list[Math.floor(rng() * list.length)]

  for (let attempt = 0; attempt < 20; attempt++) {
    const tiled: Board = { ...board, tiles }
    const far = pool.filter((i) => !reachesWithin1(tiled, positions, board.targets[i]))
    if (far.length > 0) return { target: pick(far), positions, tiles }
    const notStanding = pool.filter((i) => !isSolved(board.targets[i], positions))
    if (notStanding.length > 0) return { target: pick(notStanding), positions, tiles }
    positions = randomPositions(rng)
    tiles = makeTiles(positions)
  }
  return { target: pool[0], positions, tiles }
}
