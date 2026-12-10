import { describe, expect, it } from "vitest"
import {
  addItem,
  addPlayer,
  clearScores,
  computeRanks,
  computeTotals,
  countFilled,
  createBoard,
  loadBoard,
  parseScore,
  removeItem,
  removePlayer,
  renameItem,
  renamePlayer,
  setHideMode,
  setRevealed,
  setScore,
  setWinRule,
  type Scoreboard,
} from "./scoreboard"

function boardWith(scores: number[][]): Scoreboard {
  // scores[itemIndex][playerIndex]
  let b = createBoard()
  while (b.players.length < scores[0].length) b = addPlayer(b)
  while (b.items.length < scores.length) b = addItem(b)
  while (b.items.length > scores.length) b = removeItem(b, b.items[b.items.length - 1].id)
  scores.forEach((row, i) =>
    row.forEach((v, p) => {
      b = setScore(b, b.items[i].id, b.players[p].id, String(v))
    }),
  )
  return b
}

describe("createBoard", () => {
  it("플레이어 2명, 항목 3개로 시작하고 결정적인 id 를 쓴다", () => {
    const a = createBoard()
    const b = createBoard()
    expect(a.players.map((p) => p.name)).toEqual(["플레이어 1", "플레이어 2"])
    expect(a.items.map((i) => i.name)).toEqual(["항목 1", "항목 2", "항목 3"])
    expect(a).toEqual(b)
    expect(a.winRule).toBe("high")
    expect(a.hideMode).toBe(false)
    expect(a.revealed).toBe(false)
  })
})

describe("플레이어/항목 편집", () => {
  it("추가하면 이어지는 이름과 겹치지 않는 id 를 받는다", () => {
    let b = addPlayer(createBoard())
    b = addItem(b)
    expect(b.players[2].name).toBe("플레이어 3")
    expect(b.items[3].name).toBe("항목 4")
    const ids = [...b.players, ...b.items].map((x) => x.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("삭제 후 다시 추가해도 id 가 겹치지 않는다", () => {
    let b = createBoard()
    b = removePlayer(b, b.players[1].id)
    b = addPlayer(b)
    expect(b.players[0].id).not.toBe(b.players[1].id)
  })

  it("이름을 바꾼다", () => {
    let b = createBoard()
    b = renamePlayer(b, b.players[0].id, "민수")
    b = renameItem(b, b.items[0].id, "기차")
    expect(b.players[0].name).toBe("민수")
    expect(b.items[0].name).toBe("기차")
  })

  it("마지막 하나는 삭제하지 않는다", () => {
    let b = createBoard()
    b = removePlayer(b, b.players[0].id)
    b = removePlayer(b, b.players[0].id)
    expect(b.players).toHaveLength(1)
    b = removeItem(b, b.items[0].id)
    b = removeItem(b, b.items[0].id)
    b = removeItem(b, b.items[0].id)
    expect(b.items).toHaveLength(1)
  })

  it("삭제된 플레이어/항목의 점수는 지워진다", () => {
    let b = boardWith([[1, 2], [3, 4], [5, 6]])
    const p2 = b.players[1].id
    const i1 = b.items[0].id
    b = removePlayer(b, p2)
    b = removeItem(b, i1)
    expect(Object.keys(b.scores)).not.toContain(i1)
    for (const row of Object.values(b.scores)) expect(Object.keys(row)).not.toContain(p2)
  })
})

describe("parseScore", () => {
  it("숫자, 음수, 소수를 읽는다", () => {
    expect(parseScore("12")).toBe(12)
    expect(parseScore(" -3 ")).toBe(-3)
    expect(parseScore("1.5")).toBe(1.5)
  })
  it("빈칸이나 입력 중인 값은 null", () => {
    expect(parseScore("")).toBeNull()
    expect(parseScore("-")).toBeNull()
    expect(parseScore(".")).toBeNull()
    expect(parseScore("abc")).toBeNull()
    expect(parseScore(undefined)).toBeNull()
  })
  it("'1.' 은 1 로 읽는다", () => {
    expect(parseScore("1.")).toBe(1)
  })
})

describe("computeTotals", () => {
  it("열별로 합산하고 빈칸은 0 으로 본다", () => {
    let b = boardWith([[1, 2], [3, 4], [5, 6]])
    b = setScore(b, b.items[2].id, b.players[1].id, "")
    expect(computeTotals(b)).toEqual({ [b.players[0].id]: 9, [b.players[1].id]: 6 })
  })
  it("소수 합산 오차를 없앤다", () => {
    const b = boardWith([[0.1], [0.2], [0]])
    expect(computeTotals(b)[b.players[0].id]).toBe(0.3)
  })
})

describe("computeRanks", () => {
  it("높은 점수 승리: 동점은 같은 순위", () => {
    const b = boardWith([[10, 10, 5, 20]])
    const [a, c, d, e] = b.players.map((p) => p.id)
    expect(computeRanks(b, computeTotals(b))).toEqual({ [e]: 1, [a]: 2, [c]: 2, [d]: 4 })
  })
  it("낮은 점수 승리", () => {
    const b = setWinRule(boardWith([[10, 10, 5, 20]]), "low")
    const [a, c, d, e] = b.players.map((p) => p.id)
    expect(computeRanks(b, computeTotals(b))).toEqual({ [d]: 1, [a]: 2, [c]: 2, [e]: 4 })
  })
})

describe("countFilled", () => {
  it("숫자로 채워진 칸 수를 센다", () => {
    let b = createBoard()
    expect(countFilled(b)).toEqual({ filled: 0, total: 6 })
    b = setScore(b, b.items[0].id, b.players[0].id, "3")
    b = setScore(b, b.items[1].id, b.players[0].id, "-")
    expect(countFilled(b)).toEqual({ filled: 1, total: 6 })
  })
})

describe("가리기와 초기화", () => {
  it("가리기를 켜면 공개 상태가 풀린다", () => {
    let b = setRevealed(setHideMode(createBoard(), true), true)
    expect(b.revealed).toBe(true)
    b = setHideMode(setHideMode(b, false), true)
    expect(b.revealed).toBe(false)
  })
  it("clearScores 는 점수와 공개 상태만 비운다", () => {
    let b = boardWith([[1, 2], [3, 4], [5, 6]])
    b = renamePlayer(b, b.players[0].id, "민수")
    b = setRevealed(setHideMode(b, true), true)
    const cleared = clearScores(b)
    expect(cleared.scores).toEqual({})
    expect(cleared.revealed).toBe(false)
    expect(cleared.hideMode).toBe(true)
    expect(cleared.players).toEqual(b.players)
    expect(cleared.items).toEqual(b.items)
  })
})

describe("loadBoard", () => {
  it("저장한 값을 그대로 복원한다", () => {
    const b = renamePlayer(boardWith([[1, 2]]), "p1", "민수")
    expect(loadBoard(JSON.stringify(b))).toEqual(b)
  })
  it("없거나 손상된 값이면 기본 점수판", () => {
    expect(loadBoard(null)).toEqual(createBoard())
    expect(loadBoard("{not json")).toEqual(createBoard())
    expect(loadBoard(JSON.stringify({ players: [] }))).toEqual(createBoard())
    expect(loadBoard(JSON.stringify({ players: "x", items: [] }))).toEqual(createBoard())
  })
  it("seq 가 기존 id 보다 작으면 올려서 id 충돌을 막는다", () => {
    const b = addPlayer(createBoard())
    const loaded = loadBoard(JSON.stringify({ ...b, seq: 0 }))
    const next = addPlayer(loaded)
    const ids = next.players.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
