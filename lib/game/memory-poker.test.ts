import { describe, expect, it } from "vitest"
import {
  bestPicks,
  BOARD_SIZE,
  cardLabel,
  compareHands,
  DECK,
  evaluateHand,
  generatePokerRound,
  handOf,
  mulberry32,
  pokerPhaseAt,
  pokerTimeline,
  roundWinners,
  SHARED_SIZE,
  type PokerRound,
} from "./memory-poker"

const h = (s: string) => evaluateHand(s.split(" "))

describe("카드", () => {
  it("52장, 모두 다르다", () => {
    expect(DECK).toHaveLength(52)
    expect(new Set(DECK).size).toBe(52)
  })
  it("표시: T 는 10, ♥♦ 는 빨강", () => {
    expect(cardLabel("Th")).toEqual({ rank: "10", suit: "♥", red: true })
    expect(cardLabel("As")).toEqual({ rank: "A", suit: "♠", red: false })
    expect(cardLabel("2c")).toEqual({ rank: "2", suit: "♣", red: false })
    expect(cardLabel("Qd")).toEqual({ rank: "Q", suit: "♦", red: true })
  })
})

describe("evaluateHand", () => {
  it("족보 9종", () => {
    expect(h("2c 7d 9h Js Kd").category).toBe(0)
    expect(h("Kc Kd 9h Js 2d").category).toBe(1)
    expect(h("Kc Kd 9h 9s 2d").category).toBe(2)
    expect(h("Kc Kd Kh 9s 2d").category).toBe(3)
    expect(h("5c 6d 7h 8s 9d").category).toBe(4)
    expect(h("2h 7h 9h Jh Kh").category).toBe(5)
    expect(h("Kc Kd Kh 9s 9d").category).toBe(6)
    expect(h("Kc Kd Kh Ks 9d").category).toBe(7)
    expect(h("5h 6h 7h 8h 9h").category).toBe(8)
    expect(h("Th Jh Qh Kh Ah").label).toBe("로열 플러시")
  })

  it("라벨", () => {
    expect(h("2c 7d 9h Js Kd").label).toBe("K 하이카드")
    expect(h("Kc Kd 9h Js 2d").label).toBe("K 원페어")
    expect(h("Kc Kd 9h 9s 2d").label).toBe("K·9 투페어")
    expect(h("Tc Td Th 9s 2d").label).toBe("10 트리플")
    expect(h("5c 6d 7h 8s 9d").label).toBe("9 스트레이트")
    expect(h("2h 7h 9h Jh Kh").label).toBe("K 플러시")
    expect(h("Kc Kd Kh 9s 9d").label).toBe("K·9 풀하우스")
    expect(h("Kc Kd Kh Ks 9d").label).toBe("K 포카드")
    expect(h("5h 6h 7h 8h 9h").label).toBe("9 스트레이트 플러시")
  })

  it("휠 스트레이트는 5-high, 6-high 보다 낮고 A-high 가 가장 높다", () => {
    expect(h("Ac 2d 3h 4s 5d").ranks[0]).toBe(5)
    expect(h("Ac 2d 3h 4s 5d").category).toBe(4)
    expect(compareHands(h("Ac 2d 3h 4s 5d"), h("2c 3d 4h 5s 6d"))).toBeLessThan(0)
    expect(compareHands(h("Tc Jd Qh Ks Ad"), h("9c Td Jh Qs Kd"))).toBeGreaterThan(0)
    expect(h("Qc Kd Ah 2s 3d").category).toBe(0) // 돌아가는 스트레이트 없음
    expect(h("Ah 2h 3h 4h 5h").category).toBe(8) // 휠 스트레이트 플러시
    expect(h("Ah 2h 3h 4h 5h").label).toBe("5 스트레이트 플러시")
  })

  it("같은 족보는 조합 숫자, 그다음 키커", () => {
    expect(compareHands(h("Kc Kd 9h 9s 2d"), h("Qc Qd Jh Js Ad"))).toBeGreaterThan(0) // 높은 페어 먼저
    expect(compareHands(h("Kc Kd 9h 9s 3d"), h("Kh Ks 9c 9d 2c"))).toBeGreaterThan(0) // 키커
    expect(compareHands(h("Kc Kd Kh 2s 2d"), h("Qc Qd Qh As Ad"))).toBeGreaterThan(0) // 풀하우스는 트리플 먼저
    expect(compareHands(h("Ac Kd 9h 7s 3d"), h("Ad Kc 9s 7h 2d"))).toBeGreaterThan(0)
    expect(compareHands(h("8c 8d Ah 4s 3d"), h("8h 8s Kc Qd Jc"))).toBeGreaterThan(0) // 원페어 키커
    expect(compareHands(h("2c 2d 2h 2s 3d"), h("Ac Ad Ah Ks Kd"))).toBeGreaterThan(0) // 포카드 > 풀하우스
  })

  it("문양은 비교하지 않는다(완전 동점)", () => {
    expect(compareHands(h("Kc Kd 9h 7s 2d"), h("Kh Ks 9c 7d 2c"))).toBe(0)
    expect(h("Kc Kd 9h 7s 2d").value).toBe(h("Kh Ks 9c 7d 2c").value)
  })

  it("value 순서 = compareHands 순서", () => {
    const rnd = mulberry32(11)
    const hand = () => {
      const pool = [...DECK]
      const out: string[] = []
      for (let i = 0; i < 5; i++) out.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0])
      return evaluateHand(out)
    }
    for (let i = 0; i < 500; i++) {
      const a = hand()
      const b = hand()
      expect(Math.sign(a.value - b.value)).toBe(Math.sign(compareHands(a, b)))
    }
  })

  it("value 식: category*16^5 + ranks 를 16진 자리로", () => {
    expect(h("Kc Kd 9h 9s 2d").value).toBe(2 * 16 ** 5 + 13 * 16 ** 4 + 9 * 16 ** 3 + 2 * 16 ** 2)
    expect(h("Ac 2d 3h 4s 5d").value).toBe(4 * 16 ** 5 + 5 * 16 ** 4)
  })
})

describe("generatePokerRound", () => {
  it("16 + 3 장 모두 다르고 같은 시드면 같다", () => {
    for (let seed = 1; seed <= 200; seed++) {
      const r = generatePokerRound(mulberry32(seed))
      expect(r.board).toHaveLength(BOARD_SIZE)
      expect(r.shared).toHaveLength(SHARED_SIZE)
      expect(new Set([...r.board, ...r.shared]).size).toBe(19)
      ;[...r.board, ...r.shared].forEach((c) => expect(DECK).toContain(c))
    }
    expect(generatePokerRound(mulberry32(7))).toEqual(generatePokerRound(mulberry32(7)))
  })
})

// 자리 0,1 = A A, 2,3 = K K, 4,5 = 2c 3c, 나머지는 서로 안 이어지는 낮은 카드
const ROUND: PokerRound = {
  board: ["Ah", "Ad", "Kh", "Kd", "2c", "3c", "4d", "6h", "8s", "Td", "Js", "5h", "7c", "9d", "Qh", "Jd"],
  shared: ["As", "Ks", "7d"],
}

describe("handOf / bestPicks", () => {
  it("두 자리가 아니면 null", () => {
    expect(handOf(ROUND, [0])).toBeNull()
    expect(handOf(ROUND, [0, 0])).toBeNull()
    expect(handOf(ROUND, [0, 16])).toBeNull()
    expect(handOf(ROUND, [])).toBeNull()
  })
  it("고른 두 장 + 공유 세 장", () => {
    expect(handOf(ROUND, [0, 1])!.label).toBe("A 트리플")
    expect(handOf(ROUND, [2, 3])!.label).toBe("K 트리플")
    expect(handOf(ROUND, [0, 2])!.label).toBe("A·K 투페어")
  })
  it("120 조합 중 최고, 같은 최고인 자리 모두", () => {
    const best = bestPicks(ROUND)
    expect(best.hand.label).toBe("A 트리플")
    expect(best.picks).toEqual([[0, 1]])
    // 같은 최고가 여럿: 공유가 A K Q, 판에 J T 가 두 벌이면 브로드웨이 스트레이트 여러 조합
    const tie = bestPicks({
      board: ["Jh", "Td", "Js", "Tc", "2c", "3c", "4d", "6h", "8s", "5h", "7c", "9d", "2d", "3d", "4c", "6c"],
      shared: ["Ah", "Kd", "Qc"],
    })
    expect(tie.hand.label).toBe("A 스트레이트")
    expect(tie.picks.map((p) => [...p].sort((x, y) => x - y))).toEqual(
      expect.arrayContaining([
        [0, 1],
        [0, 3],
        [1, 2],
        [2, 3],
      ]),
    )
    expect(tie.picks).toHaveLength(4)
  })
})

describe("roundWinners", () => {
  it("최고 모두, 두 자리 아니면 제외", () => {
    expect(roundWinners(ROUND, { a: [0, 1], b: [1, 0], c: [2, 3], d: null, e: [5] }).sort()).toEqual(["a", "b"])
  })
  it("아무도 유효하게 안 고르면 승자 없음", () => {
    expect(roundWinners(ROUND, { a: null, b: [3] })).toEqual([])
  })
  it("한 명뿐이면 최고 족보와 같을 때만 승(연습 규칙)", () => {
    expect(roundWinners(ROUND, { a: [0, 1] })).toEqual(["a"])
    expect(roundWinners(ROUND, { a: [2, 3] })).toEqual([])
    expect(roundWinners(ROUND, { a: null })).toEqual([])
  })
})

describe("시간표", () => {
  it("안내 5초 + 암기 20초 = 25초 뒤 고르기", () => {
    expect(pokerTimeline()).toEqual({ leadMs: 5000, memorizeMs: 20000, pickAtMs: 25000 })
    expect(pokerPhaseAt(0)).toEqual({ kind: "intro" })
    expect(pokerPhaseAt(2100)).toEqual({ kind: "count", n: 3 })
    expect(pokerPhaseAt(4999)).toEqual({ kind: "count", n: 1 })
    expect(pokerPhaseAt(5000)).toEqual({ kind: "memorize", secondsLeft: 20 })
    expect(pokerPhaseAt(24500)).toEqual({ kind: "memorize", secondsLeft: 1 })
    expect(pokerPhaseAt(25000)).toEqual({ kind: "pick" })
    expect(pokerPhaseAt(99999)).toEqual({ kind: "pick" })
  })
})
