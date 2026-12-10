// 범용 보드게임 점수판의 상태와 계산. 모든 함수는 새 객체를 돌려준다(불변).

export type Player = { id: string; name: string }
export type Item = { id: string; name: string }
export type WinRule = "high" | "low"

export type Scoreboard = {
  players: Player[]
  items: Item[]
  /** itemId -> playerId -> 입력 원문(입력 중인 "-", "1." 도 그대로 보존) */
  scores: Record<string, Record<string, string>>
  winRule: WinRule
  /** 합계 가리기 모드 */
  hideMode: boolean
  /** 가리기 모드에서 결과를 공개했는지 */
  revealed: boolean
  /** 다음 id 번호. 서버/클라이언트 첫 렌더가 같도록 id 는 결정적으로 만든다 */
  seq: number
}

const omit = <T>(obj: Record<string, T>, key: string): Record<string, T> =>
  Object.fromEntries(Object.entries(obj).filter(([k]) => k !== key))

export function createBoard(): Scoreboard {
  return {
    players: [
      { id: "p1", name: "플레이어 1" },
      { id: "p2", name: "플레이어 2" },
    ],
    items: [
      { id: "i3", name: "항목 1" },
      { id: "i4", name: "항목 2" },
      { id: "i5", name: "항목 3" },
    ],
    scores: {},
    winRule: "high",
    hideMode: false,
    revealed: false,
    seq: 6,
  }
}

export function addPlayer(b: Scoreboard): Scoreboard {
  const player = { id: `p${b.seq}`, name: `플레이어 ${b.players.length + 1}` }
  return { ...b, players: [...b.players, player], seq: b.seq + 1 }
}

export function removePlayer(b: Scoreboard, playerId: string): Scoreboard {
  if (b.players.length <= 1) return b
  const scores = Object.fromEntries(
    Object.entries(b.scores).map(([itemId, row]) => [itemId, omit(row, playerId)]),
  )
  return { ...b, players: b.players.filter((p) => p.id !== playerId), scores }
}

export function renamePlayer(b: Scoreboard, playerId: string, name: string): Scoreboard {
  return { ...b, players: b.players.map((p) => (p.id === playerId ? { ...p, name } : p)) }
}

export function addItem(b: Scoreboard): Scoreboard {
  const item = { id: `i${b.seq}`, name: `항목 ${b.items.length + 1}` }
  return { ...b, items: [...b.items, item], seq: b.seq + 1 }
}

export function removeItem(b: Scoreboard, itemId: string): Scoreboard {
  if (b.items.length <= 1) return b
  return { ...b, items: b.items.filter((i) => i.id !== itemId), scores: omit(b.scores, itemId) }
}

export function renameItem(b: Scoreboard, itemId: string, name: string): Scoreboard {
  return { ...b, items: b.items.map((i) => (i.id === itemId ? { ...i, name } : i)) }
}

export function setScore(b: Scoreboard, itemId: string, playerId: string, raw: string): Scoreboard {
  return { ...b, scores: { ...b.scores, [itemId]: { ...b.scores[itemId], [playerId]: raw } } }
}

export function clearScores(b: Scoreboard): Scoreboard {
  return { ...b, scores: {}, revealed: false }
}

export function setWinRule(b: Scoreboard, winRule: WinRule): Scoreboard {
  return { ...b, winRule }
}

export function setHideMode(b: Scoreboard, hideMode: boolean): Scoreboard {
  return { ...b, hideMode, revealed: false }
}

export function setRevealed(b: Scoreboard, revealed: boolean): Scoreboard {
  return { ...b, revealed }
}

/** 입력 원문을 숫자로. 빈칸, "-", "." 처럼 아직 숫자가 아닌 값은 null */
export function parseScore(raw: string | undefined): number | null {
  if (raw === undefined) return null
  const s = raw.trim()
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null
  return Number(s)
}

// 0.1 + 0.2 같은 부동소수 오차를 표시에서 없앤다
const round = (n: number) => Math.round(n * 1e6) / 1e6

export function computeTotals(b: Scoreboard): Record<string, number> {
  const totals: Record<string, number> = {}
  for (const p of b.players) {
    let sum = 0
    for (const i of b.items) sum += parseScore(b.scores[i.id]?.[p.id]) ?? 0
    totals[p.id] = round(sum)
  }
  return totals
}

/** 승리 기준에 따른 순위. 동점은 같은 순위, 다음 순위는 건너뛴다(1, 1, 3) */
export function computeRanks(b: Scoreboard, totals: Record<string, number>): Record<string, number> {
  const better = (x: number, y: number) => (b.winRule === "high" ? x > y : x < y)
  const ranks: Record<string, number> = {}
  for (const p of b.players) {
    ranks[p.id] = 1 + b.players.filter((o) => better(totals[o.id], totals[p.id])).length
  }
  return ranks
}

export function countFilled(b: Scoreboard): { filled: number; total: number } {
  let filled = 0
  for (const i of b.items) {
    for (const p of b.players) if (parseScore(b.scores[i.id]?.[p.id]) !== null) filled++
  }
  return { filled, total: b.items.length * b.players.length }
}

const isNamed = (x: unknown): x is Player =>
  typeof x === "object" && x !== null &&
  typeof (x as Player).id === "string" && typeof (x as Player).name === "string"

/** localStorage 에 저장된 JSON 을 복원한다. 없거나 형식이 맞지 않으면 기본 점수판 */
export function loadBoard(raw: string | null): Scoreboard {
  if (!raw) return createBoard()
  let data: Partial<Scoreboard>
  try {
    data = JSON.parse(raw)
  } catch {
    return createBoard()
  }
  if (typeof data !== "object" || data === null) return createBoard()
  const { players, items } = data
  if (!Array.isArray(players) || !Array.isArray(items)) return createBoard()
  if (players.length === 0 || items.length === 0) return createBoard()
  if (!players.every(isNamed) || !items.every(isNamed)) return createBoard()

  const scores: Scoreboard["scores"] = {}
  const rawScores = typeof data.scores === "object" && data.scores !== null ? data.scores : {}
  for (const i of items) {
    const row = rawScores[i.id]
    if (typeof row !== "object" || row === null) continue
    for (const p of players) {
      const v = row[p.id]
      if (typeof v === "string") (scores[i.id] ??= {})[p.id] = v
    }
  }

  // 저장된 seq 가 기존 id 번호보다 작으면 새 id 가 겹친다
  const maxId = Math.max(0, ...[...players, ...items].map((x) => Number(x.id.slice(1)) || 0))
  const seq = typeof data.seq === "number" && data.seq > maxId ? data.seq : maxId + 1

  return {
    players: players.map(({ id, name }) => ({ id, name })),
    items: items.map(({ id, name }) => ({ id, name })),
    scores,
    winRule: data.winRule === "low" ? "low" : "high",
    hideMode: data.hideMode === true,
    revealed: data.revealed === true,
    seq,
  }
}
