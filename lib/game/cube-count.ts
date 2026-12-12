// 큐브 세기: 쌓인 큐브 더미를 만들고 개수를 센다.
// 큐브는 바닥이나 다른 큐브 위에만 놓이므로(공중에 뜬 큐브 없음) 칸마다 쌓인 높이만 알면 모양이 정해진다.

export type Difficulty = "easy" | "normal" | "hard" | "expert"

export type DifficultyConfig = {
  /** 화면에 보이는 이름(하/중/상) */
  label: string
  /** 총 큐브 개수 범위(양 끝 포함) */
  min: number
  max: number
  /** 바닥 판의 한 변 칸 수 */
  size: number
  /** 한 칸에 쌓을 수 있는 최대 높이 */
  maxHeight: number
  /**
   * 대칭 더미: 가운데가 가장 높고 바깥으로 갈수록 낮아지며, 좌우(또는 상하좌우) 대칭으로 쌓는다.
   * 개수는 많아도 층별로 세거나 한쪽만 세어 곱하면 셀 수 있다. size 는 홀수여야 한다
   */
  symmetric?: boolean
}

export const DIFFICULTIES: Record<Difficulty, DifficultyConfig> = {
  easy: { label: "하", min: 6, max: 12, size: 3, maxHeight: 3 },
  normal: { label: "중", min: 13, max: 24, size: 4, maxHeight: 4 },
  hard: { label: "상", min: 25, max: 40, size: 5, maxHeight: 5 },
  expert: { label: "최상", min: 45, max: 80, size: 7, maxHeight: 6, symmetric: true },
}

export const DIFFICULTY_ORDER: Difficulty[] = ["easy", "normal", "hard", "expert"]

/** heights[z][x]: 그 칸에 쌓인 큐브 수(0 = 빈 칸). 빈 테두리 줄/열 없이 잘라 둔다 */
export type CubePile = {
  width: number
  depth: number
  heights: number[][]
  total: number
}

/** 카메라가 내려다보는 각도. 그리기와 가시성 검사가 같은 값을 쓴다 */
export const CAMERA_ELEVATION = (30 * Math.PI) / 180

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const randInt = (rnd: () => number, min: number, max: number) => min + Math.floor(rnd() * (max - min + 1))

function pickWeighted<T>(items: T[], weights: number[], rnd: () => number): T {
  const sum = weights.reduce((a, b) => a + b, 0)
  let r = rnd() * sum
  for (let i = 0; i < items.length; i++) {
    r -= weights[i]
    if (r < 0) return items[i]
  }
  return items[items.length - 1]
}

export const countCubes = (heights: number[][]) => heights.reduce((sum, row) => sum + row.reduce((a, b) => a + b, 0), 0)

export const pileMaxHeight = (pile: CubePile) => Math.max(0, ...pile.heights.flat())

/** 같은 모양인지 비교하는 키 */
export const pileKey = (pile: CubePile) => `${pile.width}x${pile.depth}:${pile.heights.map((r) => r.join(",")).join("/")}`

const heightAt = (pile: CubePile, x: number, z: number) =>
  x < 0 || z < 0 || x >= pile.width || z >= pile.depth ? 0 : pile.heights[z][x]

const DIRS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const

/**
 * (x, z) 칸 맨 위 큐브의 윗면 가운데가 한 바퀴 도는 동안 한 번이라도 보이는지.
 * 카메라 쪽으로 광선을 쏘아 더 높은 기둥에 막히는지 본다.
 */
export function isTopVisible(pile: CubePile, x: number, z: number, elevation = CAMERA_ELEVATION, samples = 36): boolean {
  const h = heightAt(pile, x, z)
  if (h === 0) return true
  const top = pileMaxHeight(pile)
  const ce = Math.cos(elevation)
  const se = Math.sin(elevation)
  const step = 0.04
  for (let i = 0; i < samples; i++) {
    const a = (i / samples) * Math.PI * 2
    const dx = ce * Math.sin(a)
    const dz = ce * Math.cos(a)
    let blocked = false
    for (let t = step; ; t += step) {
      const y = h + se * t
      if (y >= top) break
      const px = x + 0.5 + dx * t
      const pz = z + 0.5 + dz * t
      if (heightAt(pile, Math.floor(px), Math.floor(pz)) > y) {
        blocked = true
        break
      }
    }
    if (!blocked) return true
  }
  return false
}

export function allTopsVisible(pile: CubePile, elevation = CAMERA_ELEVATION): boolean {
  for (let z = 0; z < pile.depth; z++) {
    for (let x = 0; x < pile.width; x++) {
      if (!isTopVisible(pile, x, z, elevation)) return false
    }
  }
  return true
}

/** 큐브가 놓인 칸들이 변으로 이어져 한 덩어리인지 */
export function isConnected(pile: CubePile): boolean {
  const cells: [number, number][] = []
  for (let z = 0; z < pile.depth; z++) for (let x = 0; x < pile.width; x++) if (pile.heights[z][x] > 0) cells.push([x, z])
  if (cells.length === 0) return false
  const seen = new Set<string>([cells[0].join(",")])
  const stack = [cells[0]]
  while (stack.length) {
    const [x, z] = stack.pop()!
    for (const [dx, dz] of DIRS) {
      const nx = x + dx
      const nz = z + dz
      const key = `${nx},${nz}`
      if (heightAt(pile, nx, nz) > 0 && !seen.has(key)) {
        seen.add(key)
        stack.push([nx, nz])
      }
    }
  }
  return seen.size === cells.length
}

/** 빈 테두리 줄/열을 잘라낸다 */
export function cropHeights(heights: number[][]): CubePile {
  let minX = Infinity
  let maxX = -1
  let minZ = Infinity
  let maxZ = -1
  heights.forEach((row, z) =>
    row.forEach((h, x) => {
      if (h > 0) {
        minX = Math.min(minX, x)
        maxX = Math.max(maxX, x)
        minZ = Math.min(minZ, z)
        maxZ = Math.max(maxZ, z)
      }
    }),
  )
  if (maxX < 0) return { width: 0, depth: 0, heights: [], total: 0 }
  const cropped = heights.slice(minZ, maxZ + 1).map((row) => row.slice(minX, maxX + 1))
  return { width: maxX - minX + 1, depth: maxZ - minZ + 1, heights: cropped, total: countCubes(cropped) }
}

/** size×size 판에서 칸 cells 개를 변으로 이어 붙여 고른다. 이웃이 많은 칸을 더 잘 골라 뭉친 모양이 된다 */
function growFootprint(size: number, cells: number, rnd: () => number): boolean[][] {
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false))
  const inside = (x: number, z: number) => x >= 0 && z >= 0 && x < size && z < size
  grid[randInt(rnd, 0, size - 1)][randInt(rnd, 0, size - 1)] = true
  for (let n = 1; n < cells; n++) {
    const candidates: [number, number][] = []
    const weights: number[] = []
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        if (grid[z][x]) continue
        const filled = DIRS.filter(([dx, dz]) => inside(x + dx, z + dz) && grid[z + dz][x + dx]).length
        if (filled > 0) {
          candidates.push([x, z])
          weights.push(filled * filled)
        }
      }
    }
    const [x, z] = pickWeighted(candidates, weights, rnd)
    grid[z][x] = true
  }
  return grid
}

function buildCandidate(config: DifficultyConfig, total: number, rnd: () => number): CubePile {
  const { size, maxHeight } = config
  // 바닥에 닿는 칸 수: 너무 납작하지도, 탑 하나로 몰리지도 않게
  const lo = Math.ceil(total / maxHeight)
  const hi = Math.min(total, size * size)
  const upper = Math.max(lo, Math.min(hi, Math.round(total * 0.7)))
  const cells = randInt(rnd, lo, upper)

  const grid = growFootprint(size, cells, rnd)
  const heights = grid.map((row) => row.map((on) => (on ? 1 : 0)))
  const avgNeighbor = (x: number, z: number) => {
    let sum = 0
    let n = 0
    for (const [dx, dz] of DIRS) {
      const nx = x + dx
      const nz = z + dz
      if (nx >= 0 && nz >= 0 && nx < size && nz < size && heights[nz][nx] > 0) {
        sum += heights[nz][nx]
        n++
      }
    }
    return n ? sum / n : 0
  }

  // 남은 큐브를 하나씩 올린다. 이미 높은 칸, 높은 이웃 옆일수록 잘 올라가 더미 모양이 된다
  for (let extra = total - cells; extra > 0; extra--) {
    const candidates: [number, number][] = []
    const weights: number[] = []
    for (let z = 0; z < size; z++) {
      for (let x = 0; x < size; x++) {
        const h = heights[z][x]
        if (h > 0 && h < maxHeight) {
          candidates.push([x, z])
          weights.push(1 + 0.6 * h + 0.5 * avgNeighbor(x, z))
        }
      }
    }
    const [x, z] = pickWeighted(candidates, weights, rnd)
    heights[z][x]++
  }
  return cropHeights(heights)
}

/**
 * 가운데에서 바깥으로 갈수록 높이가 같거나 낮아지는 사분면. q[i][j] 는 가운데에서 x 로 i, z 로 j 떨어진 칸.
 * fixedAxis 를 주면 z 거리 0 줄(가운데 줄)을 그 값으로 고정한다(좌우 대칭에서 앞뒤 두 쪽이 가운데 줄을 공유).
 */
function monotoneQuadrant(
  r: number,
  peak: number,
  keep: number,
  rnd: () => number,
  options: { fixedAxis?: number[]; diagonal?: boolean } = {},
): number[][] {
  const q = Array.from({ length: r + 1 }, () => Array<number>(r + 1).fill(0))
  for (let i = 0; i <= r; i++) {
    for (let j = 0; j <= r; j++) {
      if (options.diagonal && j < i) {
        q[i][j] = q[j][i]
        continue
      }
      if (options.fixedAxis && j === 0) {
        q[i][0] = options.fixedAxis[i]
        continue
      }
      if (i === 0 && j === 0) {
        q[0][0] = peak
        continue
      }
      const cap = Math.min(i > 0 ? q[i - 1][j] : Infinity, j > 0 ? q[i][j - 1] : Infinity)
      const roll = rnd()
      const drop = roll < keep ? 0 : roll < keep + (1 - keep) * 0.75 ? 1 : 2
      q[i][j] = Math.max(0, cap - drop)
    }
  }
  return q
}

/** 최상 난이도용 대칭 더미 후보. 상하좌우 대칭(때로는 대각선까지) 또는 좌우 대칭 */
function buildSymmetricCandidate(config: DifficultyConfig, rnd: () => number): CubePile {
  const r = Math.floor(config.size / 2)
  const n = 2 * r + 1
  const peak = randInt(rnd, Math.max(2, config.maxHeight - 2), config.maxHeight)
  // 높이를 유지할 확률. 퍼즐마다 달라 뾰족한 산부터 넓은 단상까지 나온다
  const keep = 0.3 + rnd() * 0.35
  const fourWay = rnd() < 0.55
  const front = monotoneQuadrant(r, peak, keep, rnd, { diagonal: fourWay && rnd() < 0.5 })
  const back = fourWay ? front : monotoneQuadrant(r, peak, keep, rnd, { fixedAxis: front.map((row) => row[0]) })

  const heights = Array.from({ length: n }, () => Array<number>(n).fill(0))
  for (let dz = -r; dz <= r; dz++) {
    for (let dx = -r; dx <= r; dx++) {
      const q = dz >= 0 ? front : back
      heights[r + dz][r + dx] = q[Math.abs(dx)][Math.abs(dz)]
    }
  }
  return cropHeights(heights)
}

/**
 * 난이도 범위 안의 개수로 새 큐브 더미를 만든다.
 * 모든 칸의 맨 위가 한 바퀴 도는 동안 보이는(그래서 개수를 셀 수 있는) 모양만 고른다.
 * avoidKey 와 같은 모양(직전 문제)은 다시 내지 않는다.
 */
export function generatePile(difficulty: Difficulty, rnd: () => number = Math.random, avoidKey?: string): CubePile {
  const config = DIFFICULTIES[difficulty]
  let fallback: CubePile | null = null
  for (let attempt = 0; attempt < 400; attempt++) {
    const pile = config.symmetric
      ? buildSymmetricCandidate(config, rnd)
      : buildCandidate(config, randInt(rnd, config.min, config.max), rnd)
    if (pile.total < config.min || pile.total > config.max) continue
    if (avoidKey && pileKey(pile) === avoidKey) continue
    if (allTopsVisible(pile)) return pile
    fallback ??= pile
  }
  return fallback!
}

/** 입력한 답을 숫자로. 숫자가 아니면 null */
export function parseAnswer(raw: string | undefined): number | null {
  const s = (raw ?? "").trim()
  if (!/^\d+$/.test(s)) return null
  return Number(s)
}
