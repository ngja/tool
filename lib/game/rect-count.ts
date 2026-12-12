// 네모세기: 숫자판에서 칸들의 합이 타깃 넘버가 되는 직사각형(1x1 부터 가능한 가장 큰 것까지)의 개수를 센다.
// 판 배치는 두 갈래다.
//  - 직사각형 판(box): 안에 숫자가 없는 빈칸(0)이 ㄱ·T·十·ㄷ·도넛·계단 같은 모양으로 놓인다.
//    빈칸은 0으로 쳐서 직사각형에 넣어도 된다(합이 그대로라 같은 합의 직사각형이 겹쳐서 여러 개 생긴다).
//  - 모양 판: 피라미드·다이아몬드·모래시계·삼각 계단 같은 도형, 日·田 틀·H·工·十·ㄹ·사다리·E 같은 통로.
//    판 밖(null)은 그리지 않고, 판 밖이 들어간 직사각형은 세지 않는다.

import { mulberry32 } from "./cube-count"

export { mulberry32 }

export type RectDifficulty = "easy" | "normal" | "hard"

export type RectConfig = {
  label: string
  /** 직사각형 판일 때의 크기 */
  rows: number
  cols: number
  /** 다른 모양 판을 깎아 내는 정사각형 틀의 한 변 */
  box: number
  /** 칸 수 범위(직사각형 판은 숫자 칸, 모양 판은 판 위 칸) */
  minCells: number
  maxCells: number
  /** 칸 숫자는 1 ~ maxValue (규칙 무늬라 작은 숫자 몇 가지만 쓴다) */
  maxValue: number
  /** 이 난이도에서 쓰는 숫자 배치 규칙 */
  patterns: RectPattern[]
  /** 타깃 넘버 범위 */
  targetMin: number
  targetMax: number
  /** 정답(직사각형 개수) 범위 */
  answerMin: number
  answerMax: number
  /** 정답 직사각형 중 다른 정답과 겹치는 것의 최소 비율 */
  minOverlap: number
  /** 정답들이 담은 숫자 조합이 적어도 몇 가지여야 하는지 */
  minDistinct: number
  /** 정답 수 대비 서로 다른 숫자 조합의 최소 비율 */
  minDistinctRatio: number
  /** 같은 숫자 조합의 정답이 차지할 수 있는 최대 비율 */
  maxSameShare: number
  /** 반복 무늬에서 규칙을 깨는 칸 수 범위 */
  noise: [number, number]
}

/**
 * 숫자 배치 규칙. 아무렇게나 흩뿌리지 않고 무늬를 만들어, 합을 줄·덩어리 단위로 셀 수 있게 한다.
 * rows/cols: 줄무늬, checker: 바둑판, diagonal: 대각선으로 반복, blocks: 2칸 덩어리,
 * mirror: 좌우(가끔 상하도) 대칭, accent: 같은 숫자 바탕에 큰 숫자 몇 개,
 * steps: 줄마다 1씩 커지는(또는 작아지는) 숫자, gradient: 대각선으로 1씩 커지는 숫자.
 * steps·gradient 는 규칙적이면서도 옮길 때마다 담기는 숫자가 달라져, 정답들이 서로 다른 숫자 조합이 된다.
 */
export type RectPattern = "rows" | "cols" | "checker" | "diagonal" | "blocks" | "mirror" | "accent" | "steps" | "gradient"

export const RECT_PATTERNS: RectPattern[] = ["rows", "cols", "checker", "diagonal", "blocks", "mirror", "accent", "steps", "gradient"]

export const RECT_DIFFICULTIES: Record<RectDifficulty, RectConfig> = {
  easy: {
    label: "하",
    rows: 3,
    cols: 4,
    box: 4,
    minCells: 10,
    maxCells: 16,
    maxValue: 4,
    patterns: ["rows", "cols", "accent", "steps", "gradient"],
    targetMin: 4,
    targetMax: 12,
    answerMin: 3,
    answerMax: 5,
    minOverlap: 0.6,
    minDistinct: 2,
    minDistinctRatio: 0.6,
    maxSameShare: 0.4,
    noise: [0, 1],
  },
  normal: {
    label: "중",
    rows: 4,
    cols: 5,
    box: 5,
    minCells: 16,
    maxCells: 24,
    maxValue: 5,
    patterns: ["rows", "cols", "checker", "diagonal", "blocks", "mirror", "accent", "steps", "gradient"],
    targetMin: 6,
    targetMax: 18,
    answerMin: 4,
    answerMax: 8,
    minOverlap: 0.7,
    minDistinct: 3,
    minDistinctRatio: 0.6,
    maxSameShare: 0.34,
    noise: [1, 2],
  },
  hard: {
    label: "상",
    rows: 5,
    cols: 6,
    box: 6,
    minCells: 24,
    maxCells: 34,
    maxValue: 6,
    patterns: ["diagonal", "blocks", "mirror", "accent", "steps", "gradient"],
    targetMin: 8,
    targetMax: 24,
    answerMin: 6,
    answerMax: 12,
    minOverlap: 0.7,
    minDistinct: 4,
    minDistinctRatio: 0.6,
    maxSameShare: 0.25,
    noise: [1, 3],
  },
}

export const RECT_DIFFICULTY_ORDER: RectDifficulty[] = ["easy", "normal", "hard"]

/** 한 칸: 숫자(0 은 숫자가 없는 빈칸), 또는 판 밖(null) */
export type RectCell = number | null

/** grid[r][c] 숫자판과 타깃 넘버 */
export type RectPuzzle = { grid: RectCell[][]; target: number }

/** 직사각형 영역(양 끝 포함) */
export type RectArea = { top: number; left: number; bottom: number; right: number }

/** 빈칸이 놓이는 모양. rect 는 빈칸 없음, scatter 는 흩어진 빈칸 몇 개, 나머지는 숫자 칸이 그 글자 모양이 되도록 빈칸을 놓는다 */
export type RectShape = "rect" | "L" | "T" | "plus" | "ring" | "U" | "Z" | "stairs" | "scatter"

export const RECT_SHAPES: RectShape[] = ["rect", "L", "T", "plus", "ring", "U", "Z", "stairs", "scatter"]

const randInt = (rnd: () => number, min: number, max: number) => min + Math.floor(rnd() * (max - min + 1))

/** 모든 직사각형(빈 곳이 없는 것만)을 돌며 합을 구한다 */
function forEachRectangle(grid: RectCell[][], visit: (area: RectArea, sum: number) => void) {
  const rows = grid.length
  const cols = grid[0]?.length ?? 0
  for (let top = 0; top < rows; top++) {
    const colSums = Array<number>(cols).fill(0)
    const blocked = Array<boolean>(cols).fill(false)
    for (let bottom = top; bottom < rows; bottom++) {
      for (let c = 0; c < cols; c++) {
        const v = grid[bottom][c]
        if (v === null) blocked[c] = true
        else colSums[c] += v
      }
      for (let left = 0; left < cols; left++) {
        let sum = 0
        for (let right = left; right < cols; right++) {
          if (blocked[right]) break
          sum += colSums[right]
          visit({ top, left, bottom, right }, sum)
        }
      }
    }
  }
}

/** 합이 target 인 직사각형 전부. 작은 것부터, 같은 크기면 위·왼쪽부터 */
export function findRectangles(grid: RectCell[][], target: number): RectArea[] {
  const found: RectArea[] = []
  forEachRectangle(grid, (area, sum) => {
    if (sum === target) found.push(area)
  })
  return found.sort((a, b) => rectAreaSize(a) - rectAreaSize(b) || a.top - b.top || a.left - b.left)
}

export const countRectangles = (grid: RectCell[][], target: number) => findRectangles(grid, target).length

/** 합마다 그 합이 되는 직사각형 수 */
export function sumCounts(grid: RectCell[][]): Map<number, number> {
  const counts = new Map<number, number>()
  forEachRectangle(grid, (_, sum) => counts.set(sum, (counts.get(sum) ?? 0) + 1))
  return counts
}

export const rectAreaSize = (a: RectArea) => (a.bottom - a.top + 1) * (a.right - a.left + 1)

export const rectKey = (p: RectPuzzle) => `${p.target}:${p.grid.map((r) => r.map((v) => (v === null ? "_" : v)).join(",")).join("/")}`

export const cellCount = (grid: RectCell[][]) => grid.reduce((n, row) => n + row.filter((v) => v !== null).length, 0)

// ── 판 모양 ──────────────────────────────────────────────

type Mask = boolean[][]

const fullMask = (rows: number, cols: number): Mask => Array.from({ length: rows }, () => Array<boolean>(cols).fill(true))

function cut(m: Mask, top: number, left: number, h: number, w: number) {
  for (let r = top; r < top + h; r++) for (let c = left; c < left + w; c++) if (m[r]?.[c] !== undefined) m[r][c] = false
}

/** 정사각형 틀에서 모양을 깎아 낸다(방향은 나중에 돌린다) */
function shapeMask(shape: RectShape, c: RectConfig, rnd: () => number): Mask {
  const n = c.box
  const m = fullMask(n, n)
  switch (shape) {
    case "rect":
      return fullMask(c.rows, c.cols)
    case "L": // 한 모서리를 크게 깎는다
      cut(m, 0, 0, randInt(rnd, 1, n - 2), randInt(rnd, 1, n - 2))
      break
    case "T": {
      // 아래쪽 두 모서리를 같은 크기로 깎는다
      const h = randInt(rnd, 1, n - 2)
      const w = randInt(rnd, 1, Math.floor((n - 1) / 2))
      cut(m, n - h, 0, h, w)
      cut(m, n - h, n - w, h, w)
      break
    }
    case "plus": {
      // 네 모서리를 깎아 十 자
      const h = randInt(rnd, 1, Math.floor((n - 1) / 2))
      const w = randInt(rnd, 1, Math.floor((n - 1) / 2))
      cut(m, 0, 0, h, w)
      cut(m, 0, n - w, h, w)
      cut(m, n - h, 0, h, w)
      cut(m, n - h, n - w, h, w)
      break
    }
    case "ring": {
      // 가운데에 구멍
      const h = randInt(rnd, 1, n - 2)
      const w = randInt(rnd, 1, n - 2)
      cut(m, randInt(rnd, 1, n - 1 - h), randInt(rnd, 1, n - 1 - w), h, w)
      break
    }
    case "U": {
      // 한 변 가운데를 파낸 ㄷ 자
      const w = randInt(rnd, 1, n - 2)
      cut(m, 0, randInt(rnd, 1, n - 1 - w), randInt(rnd, 1, n - 2), w)
      break
    }
    case "Z": {
      // 마주 보는 두 모서리를 깎는다
      const h = randInt(rnd, 1, n - 2)
      const w = randInt(rnd, 1, Math.floor((n - 1) / 2))
      cut(m, 0, n - w, h, w)
      cut(m, n - h, 0, h, w)
      break
    }
    case "stairs": {
      // 한 모서리를 계단으로 깎고, 가끔 반대쪽도 깎아 비스듬한 띠를 만든다
      const k = randInt(rnd, 1, n - 2)
      for (let r = 0; r < k; r++) cut(m, r, n - (k - r), 1, k - r)
      if (rnd() < 0.5) {
        const j = randInt(rnd, 1, n - 2)
        for (let r = 0; r < j; r++) cut(m, n - 1 - r, 0, 1, j - r)
      }
      break
    }
    case "scatter": {
      // 여기저기 빈칸 2~5개
      for (let i = randInt(rnd, 2, 5); i > 0; i--) cut(m, randInt(rnd, 0, n - 1), randInt(rnd, 0, n - 1), 1, 1)
      break
    }
  }
  return m
}

const rotate = (m: Mask): Mask => m[0].map((_, c) => m.map((row) => row[c]).reverse())

/** 무작위로 돌리고 뒤집은 뒤, 빈 줄을 잘라 낸다 */
function orient(m: Mask, rnd: () => number): Mask {
  let out = m
  for (let i = randInt(rnd, 0, 3); i > 0; i--) out = rotate(out)
  if (rnd() < 0.5) out = out.map((row) => [...row].reverse())
  const rows = out.map((row, r) => (row.some(Boolean) ? r : -1)).filter((r) => r >= 0)
  const cols = out[0].map((_, c) => (out.some((row) => row[c]) ? c : -1)).filter((c) => c >= 0)
  return rows.map((r) => cols.map((c) => out[r][c]))
}

export function isMaskConnected(m: Mask): boolean {
  const cells: [number, number][] = []
  m.forEach((row, r) => row.forEach((on, c) => on && cells.push([r, c])))
  if (cells.length === 0) return false
  const seen = new Set([`${cells[0][0]},${cells[0][1]}`])
  const stack = [cells[0]]
  while (stack.length) {
    const [r, c] = stack.pop()!
    for (const [dr, dc] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      const nr = r + dr
      const nc = c + dc
      const key = `${nr},${nc}`
      if (m[nr]?.[nc] && !seen.has(key)) {
        seen.add(key)
        stack.push([nr, nc])
      }
    }
  }
  return seen.size === cells.length
}

/** 난이도에 맞는 숫자 칸 배치(true = 숫자 칸, false = 빈칸). 숫자 칸 수가 범위 안이고 한 덩어리 */
export function generateMask(difficulty: RectDifficulty, rnd: () => number = Math.random, shape?: RectShape): Mask {
  const c = RECT_DIFFICULTIES[difficulty]
  for (let attempt = 0; attempt < 200; attempt++) {
    const s = shape ?? RECT_SHAPES[Math.floor(rnd() * RECT_SHAPES.length)]
    const m = orient(shapeMask(s, c, rnd), rnd)
    const cells = m.flat().filter(Boolean).length
    if (s !== "rect" && (cells < c.minCells || cells > c.maxCells)) continue
    if (!isMaskConnected(m) || m.length > 8 || m[0].length > 8) continue
    return m
  }
  return fullMask(c.rows, c.cols)
}

// ── 모양 판(도형·통로) ─────────────────────────────────────

/** 판 배치. box 는 빈칸 무늬가 있는 직사각형 판, 나머지는 판 밖이 있는 모양 판 */
export type RectLayout = "box" | "pyramid" | "diamond" | "hourglass" | "triangle" | "frame" | "H" | "cross" | "snake" | "ladder" | "E"

export const RECT_LAYOUTS: RectLayout[] = ["box", "pyramid", "diamond", "hourglass", "triangle", "frame", "H", "cross", "snake", "ladder", "E"]

/** 판 위 칸 종류: 판 밖, 숫자 없는 빈칸, 숫자 칸 */
export type BoardCell = "off" | "blank" | "num"

/** 줄마다 너비를 주면 가운데(또는 왼쪽)에 맞춰 놓는다 */
function fromWidths(widths: number[], align: "center" | "left" = "center"): Mask | null {
  const w = Math.max(...widths)
  if (w > 8 || widths.length > 8 || widths.some((x) => x < 1)) return null
  return widths.map((x) => {
    const left = align === "left" ? 0 : Math.floor((w - x) / 2)
    return Array.from({ length: w }, (_, c) => c >= left && c < left + x)
  })
}

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

/** 가로줄 rows·세로줄 cols 가 지나가는 칸만 판 위에 있다(통로) */
function corridors(h: number, w: number, rows: number[], cols: number[]): Mask {
  return range(h).map((r) => range(w).map((c) => rows.includes(r) || cols.includes(c)))
}

/** 굵기 t 인 줄: start 부터 t 칸 */
const band = (start: number, t: number) => range(t).map((i) => start + i)

function layoutMask(layout: Exclude<RectLayout, "box">, rnd: () => number): Mask | null {
  switch (layout) {
    case "pyramid": {
      // 위로 갈수록 양쪽이 한 칸씩 줄어드는 계단 피라미드. 층마다 1~2줄 두께
      const steps = randInt(rnd, 3, 4)
      const top = randInt(rnd, 1, 2)
      const widths = range(steps).flatMap((i) => Array<number>(rnd() < 0.35 ? 2 : 1).fill(top + 2 * i))
      return fromWidths(widths)
    }
    case "diamond": {
      const half = randInt(rnd, 2, 4)
      const tip = randInt(rnd, 1, 2)
      const up = range(half).map((i) => tip + 2 * i)
      const middle = rnd() < 0.5 ? [up[half - 1] + 2] : [up[half - 1] + 2, up[half - 1] + 2]
      return fromWidths([...up, ...middle, ...[...up].reverse()])
    }
    case "hourglass": {
      const half = randInt(rnd, 1, 3)
      const waist = randInt(rnd, 1, 2)
      const down = range(half).map((i) => waist + 2 * (half - i))
      return fromWidths([...down, waist, ...[...down].reverse()])
    }
    case "triangle": {
      // 한 칸씩 길어지는 직각 계단
      const h = randInt(rnd, 3, 7)
      const first = randInt(rnd, 1, 3)
      const step = rnd() < 0.7 ? 1 : 2
      return fromWidths(
        range(h).map((i) => first + step * i),
        "left",
      )
    }
    case "frame": {
      // 바깥 테두리 + 가운데를 가르는 통로(日·田·目·皿 꼴)
      const h = randInt(rnd, 4, 8)
      const w = randInt(rnd, 4, 8)
      const t = rnd() < 0.25 ? 2 : 1
      const rows = [...band(0, t), ...band(h - t, t)]
      const cols = [...band(0, t), ...band(w - t, t)]
      const splitsR = randInt(rnd, 0, h >= 7 ? 2 : 1)
      const splitsC = randInt(rnd, splitsR === 0 ? 1 : 0, w >= 7 ? 2 : 1)
      for (let i = 1; i <= splitsR; i++) rows.push(Math.round((i * (h - 1)) / (splitsR + 1)))
      for (let i = 1; i <= splitsC; i++) cols.push(Math.round((i * (w - 1)) / (splitsC + 1)))
      return corridors(h, w, rows, cols)
    }
    case "H": {
      // 양쪽 기둥과 가운데 다리(돌리면 工)
      const h = randInt(rnd, 4, 7)
      const w = randInt(rnd, 4, 7)
      const t = randInt(rnd, 1, 2)
      const bar = randInt(rnd, 1, 2)
      const top = Math.floor((h - bar) / 2)
      return range(h).map((r) => range(w).map((c) => c < t || c >= w - t || (r >= top && r < top + bar)))
    }
    case "cross": {
      // 굵은 十 자 통로
      const n = randInt(rnd, 5, 8)
      const t = randInt(rnd, 1, 3)
      const start = Math.floor((n - t) / 2)
      return corridors(n, n, band(start, t), band(start, t))
    }
    case "snake": {
      // ㄹ 자로 꺾이며 이어지는 통로
      const turns = randInt(rnd, 2, 3)
      const h = turns * 2 + 1
      const w = randInt(rnd, 3, 7)
      return range(h).map((r) =>
        range(w).map((c) => {
          if (r % 2 === 0) return true
          return Math.floor(r / 2) % 2 === 0 ? c === w - 1 : c === 0
        }),
      )
    }
    case "ladder": {
      // 두 기둥과 한 칸 건너 가로대
      const h = randInt(rnd, 5, 8)
      const w = randInt(rnd, 3, 6)
      const gap = rnd() < 0.6 ? 2 : 3
      return range(h).map((r) => range(w).map((c) => c === 0 || c === w - 1 || r % gap === 0 || r === h - 1))
    }
    case "E": {
      // 등뼈 한 줄에 가지가 셋(빗 모양)
      const h = randInt(rnd, 5, 7)
      const w = randInt(rnd, 3, 6)
      const t = rnd() < 0.3 ? 2 : 1
      return corridors(h, w, [0, Math.floor((h - 1) / 2), h - 1], band(0, t))
    }
  }
}

const toBoard = (nums: Mask): BoardCell[][] => nums.map((row) => row.map((on) => (on ? "num" : "blank")))

/**
 * 난이도에 맞는 판 배치. layout 을 주지 않으면 직사각형 판(빈칸 무늬)과 여러 모양 판 중에서 고른다.
 * 모양 판은 칸 수가 범위 안이고 한 덩어리이며, 가끔 빈칸이 한두 개 섞인다.
 */
export function generateBoard(difficulty: RectDifficulty, rnd: () => number = Math.random, layout?: RectLayout): BoardCell[][] {
  const c = RECT_DIFFICULTIES[difficulty]
  // 직사각형 판은 셋 중 하나쯤. 모양 판이 실패해도 직사각형 판으로 새지 않도록 처음에 한 번만 정한다
  if (layout === "box" || (!layout && rnd() < 0.35)) return toBoard(generateMask(difficulty, rnd))
  for (let attempt = 0; attempt < 300; attempt++) {
    const kind = (layout ?? RECT_LAYOUTS[1 + Math.floor(rnd() * (RECT_LAYOUTS.length - 1))]) as Exclude<RectLayout, "box">
    const raw = layoutMask(kind, rnd)
    if (!raw) continue
    const m = orient(raw, rnd)
    const cells = m.flat().filter(Boolean).length
    if (cells < c.minCells || cells > c.maxCells || m.length < 2 || m[0].length < 2 || m.length > 8 || m[0].length > 8) continue
    if (cells === m.length * m[0].length) continue // 판 밖이 없으면(굵은 틀이 꽉 찬 경우) 모양 판이 아니다
    if (!isMaskConnected(m)) continue
    const board: BoardCell[][] = m.map((row) => row.map((on) => (on ? "num" : "off")))
    if (rnd() < 0.35) {
      const on: [number, number][] = []
      board.forEach((row, r) => row.forEach((k, col) => k === "num" && on.push([r, col])))
      for (let i = randInt(rnd, 1, 2); i > 0; i--) {
        const [r, col] = on[Math.floor(rnd() * on.length)]
        board[r][col] = "blank"
      }
    }
    return board
  }
  return toBoard(fullMask(c.rows, c.cols))
}

// ── 숫자 배치 ────────────────────────────────────────────

/** 1..max 에서 서로 다른 숫자 n개 */
function palette(rnd: () => number, n: number, max: number): number[] {
  const pool = Array.from({ length: max }, (_, i) => i + 1)
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1))
    ;[pool[i], pool[j]] = [pool[j], pool[i]]
  }
  return pool.slice(0, n)
}

/** 판 틀(rows×cols) 전체에 규칙대로 숫자를 채운다. 빈 곳은 나중에 지운다 */
export function patternValues(pattern: RectPattern, rows: number, cols: number, max: number, rnd: () => number): number[][] {
  const at = (f: (r: number, c: number) => number) => Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => f(r, c)))
  switch (pattern) {
    case "rows":
    case "cols": {
      // 2~3가지 숫자가 줄마다 돌아가며 반복
      const k = randInt(rnd, 2, 3)
      const p = palette(rnd, k, max)
      return at((r, c) => p[(pattern === "rows" ? r : c) % k])
    }
    case "checker": {
      const [a, b] = palette(rnd, 2, max)
      return at((r, c) => ((r + c) % 2 === 0 ? a : b))
    }
    case "diagonal": {
      // 세 숫자가 한 칸씩 밀리며 반복(대각선 줄무늬)
      const p = palette(rnd, 3, max)
      const shift = rnd() < 0.5 ? 1 : 2
      return at((r, c) => p[(c + r * shift) % 3])
    }
    case "blocks": {
      // 2×2(또는 1×2, 2×1) 덩어리마다 같은 숫자
      const p = palette(rnd, randInt(rnd, 2, 3), max)
      const bh = rnd() < 0.7 ? 2 : 1
      const bw = bh === 1 ? 2 : rnd() < 0.7 ? 2 : 1
      const blocks = at(() => p[Math.floor(rnd() * p.length)])
      return at((r, c) => blocks[Math.floor(r / bh)][Math.floor(c / bw)])
    }
    case "mirror": {
      // 왼쪽 절반을 오른쪽에 거울처럼 비춘다. 가끔 위아래도
      const p = palette(rnd, 3, max)
      const half = at(() => p[Math.floor(rnd() * p.length)])
      const both = rnd() < 0.4
      return at((r, c) => half[both ? Math.min(r, rows - 1 - r) : r][Math.min(c, cols - 1 - c)])
    }
    case "steps": {
      // 줄마다 1씩 커지거나 작아진다(끝까지 가면 1로 돌아간다)
      const byRow = rnd() < 0.5
      const start = randInt(rnd, 0, max - 1)
      const dir = rnd() < 0.5 ? 1 : -1
      return at((r, c) => 1 + ((((start + dir * (byRow ? r : c)) % max) + max) % max))
    }
    case "gradient": {
      // 오른쪽 아래(또는 왼쪽 아래)로 갈수록 1씩 커진다
      const start = randInt(rnd, 0, max - 1)
      const flip = rnd() < 0.5
      return at((r, c) => 1 + ((start + r + (flip ? cols - 1 - c : c)) % max))
    }
    case "accent": {
      // 같은 숫자 바탕에 큰 숫자 2~4개
      const base = randInt(rnd, 1, 2)
      const grid = at(() => base)
      const n = randInt(rnd, 2, 4)
      for (let i = 0; i < n; i++) grid[randInt(rnd, 0, rows - 1)][randInt(rnd, 0, cols - 1)] = randInt(rnd, base + 1, max)
      return grid
    }
  }
}

const areasOverlap = (a: RectArea, b: RectArea) => a.top <= b.bottom && b.top <= a.bottom && a.left <= b.right && b.left <= a.right

/** 정답 직사각형 중 다른 정답과 겹치는 것의 비율 */
export function overlapRatio(areas: RectArea[]): number {
  if (areas.length === 0) return 0
  const overlapping = areas.filter((a, i) => areas.some((b, j) => i !== j && areasOverlap(a, b))).length
  return overlapping / areas.length
}

/** 정답 하나가 담은 숫자 조합(빈칸 0 은 빼고 크기순). 같은 조합이면 사실상 같은 정답의 반복이다 */
const composition = (grid: RectCell[][], a: RectArea) => {
  const values: number[] = []
  for (let r = a.top; r <= a.bottom; r++) for (let c = a.left; c <= a.right; c++) if (grid[r][c]) values.push(grid[r][c]!)
  return values.sort((x, y) => x - y).join(",")
}

/** 정답들의 숫자 조합 가짓수와, 가장 많이 겹친 조합의 비율 */
export function compositionStats(grid: RectCell[][], areas: RectArea[]): { distinct: number; maxShare: number } {
  if (areas.length === 0) return { distinct: 0, maxShare: 0 }
  const counts = new Map<string, number>()
  for (const a of areas) {
    const key = composition(grid, a)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return { distinct: counts.size, maxShare: Math.max(...counts.values()) / areas.length }
}

/** 반복 무늬 몇 칸에 규칙을 깨는 숫자를 넣는다(옮겨도 똑같은 정답만 나오지 않도록) */
function addNoise(grid: RectCell[][], count: number, max: number, rnd: () => number) {
  const cells: [number, number][] = []
  grid.forEach((row, r) => row.forEach((v, c) => v && cells.push([r, c])))
  for (let i = 0; i < count && cells.length > 0; i++) {
    const [r, c] = cells.splice(Math.floor(rnd() * cells.length), 1)[0]
    const old = grid[r][c]!
    let v = randInt(rnd, 1, max - 1)
    if (v >= old) v++
    grid[r][c] = v
  }
}

/**
 * 새 숫자판과 타깃 넘버를 만든다. 판 배치는 문제마다 바뀌고(빈칸 무늬 직사각형, 도형, 통로), 숫자는 규칙 무늬로 채운다.
 * 정답 개수가 난이도 범위 안이고, 정답 직사각형끼리 많이 겹치며, 정답들이 서로 다른 숫자 조합인 타깃만 고른다
 * (겹칠수록, 모양·조합이 다양할수록 잘 뽑힌다).
 * avoidKey 와 같은 문제(직전 문제)는 다시 내지 않는다.
 */
export function generateRectPuzzle(
  difficulty: RectDifficulty,
  rnd: () => number = Math.random,
  avoidKey?: string,
  pattern?: RectPattern,
  layout?: RectLayout,
): RectPuzzle {
  const c = RECT_DIFFICULTIES[difficulty]
  const fill = (board: BoardCell[][], p: RectPattern): RectCell[][] => {
    const values = patternValues(p, board.length, board[0].length, c.maxValue, rnd)
    const grid = board.map((row, r) => row.map((k, col) => (k === "num" ? values[r][col] : k === "blank" ? 0 : null)))
    // 바탕+강조(accent)는 이미 불규칙하고, steps·gradient 는 옮길 때마다 숫자가 달라지니 반복 무늬에만 넣는다
    if (p !== "accent" && p !== "steps" && p !== "gradient") addNoise(grid, randInt(rnd, c.noise[0], c.noise[1]), c.maxValue, rnd)
    return grid
  }
  // 다양성 조건까지는 못 맞춰도 개수·겹침은 맞는 문제(모두 실패했을 때 낸다)
  let relaxed: RectPuzzle | null = null
  for (let attempt = 0; attempt < 800; attempt++) {
    const board = generateBoard(difficulty, rnd, layout)
    const grid = fill(board, pattern ?? c.patterns[Math.floor(rnd() * c.patterns.length)])
    const candidates: { target: number; weight: number }[] = []
    const counts = sumCounts(grid)
    for (let t = c.targetMin; t <= c.targetMax; t++) {
      const n = counts.get(t) ?? 0
      if (n < c.answerMin || n > c.answerMax) continue
      const areas = findRectangles(grid, t)
      const ratio = overlapRatio(areas)
      if (ratio < c.minOverlap) continue
      if (!relaxed && !(avoidKey && rectKey({ grid, target: t }) === avoidKey)) relaxed = { grid, target: t }
      // 같은 숫자 조합만 되풀이되는 타깃은 버린다
      const { distinct, maxShare } = compositionStats(grid, areas)
      if (distinct < c.minDistinct || distinct < c.minDistinctRatio * areas.length || maxShare > c.maxSameShare) continue
      // 정답 모양(가로×세로)과 숫자 조합이 여러 가지일수록 잘 뽑는다
      const shapes = new Set(areas.map((x) => `${x.bottom - x.top}x${x.right - x.left}`)).size
      const variety = (1 + 0.5 * Math.min(shapes - 1, 3)) * (distinct / areas.length)
      candidates.push({ target: t, weight: ratio * ratio * variety })
    }
    if (candidates.length === 0) continue
    let pick = rnd() * candidates.reduce((s, x) => s + x.weight, 0)
    const chosen = candidates.find((x) => (pick -= x.weight) < 0) ?? candidates[candidates.length - 1]
    const puzzle = { grid, target: chosen.target }
    if (avoidKey && rectKey(puzzle) === avoidKey) continue
    return puzzle
  }
  // 거의 일어나지 않지만, 조건을 못 맞추면 가까운 문제라도 낸다
  if (relaxed) return relaxed
  const grid = fill(toBoard(fullMask(c.rows, c.cols)), "steps")
  const counts = sumCounts(grid)
  let target = c.targetMin
  for (let t = c.targetMin; t <= c.targetMax; t++) if ((counts.get(t) ?? 0) >= c.answerMin) target = t
  return { grid, target }
}

/** 서버에서 받은 값이 네모세기 문제 모양인지 */
export function parseRectPuzzle(raw: unknown): RectPuzzle | null {
  if (!raw || typeof raw !== "object") return null
  const { grid, target } = raw as { grid?: unknown; target?: unknown }
  if (!Array.isArray(grid) || grid.length === 0 || typeof target !== "number") return null
  const cols = Array.isArray(grid[0]) ? grid[0].length : 0
  if (cols === 0) return null
  const ok = grid.every((row) => Array.isArray(row) && row.length === cols && row.every((v) => v === null || Number.isInteger(v)))
  if (!ok || cellCount(grid as RectCell[][]) === 0) return null
  return { grid: grid as RectCell[][], target }
}
