import { describe, expect, it } from "vitest"
import { cubePollInterval, formatDiff, isFatalCubeError, normalizeCubeRoomCode, pileFromHeights } from "./logic"

describe("normalizeCubeRoomCode", () => {
  it("코드나 링크에서 6자리 코드를 꺼낸다", () => {
    expect(normalizeCubeRoomCode(" k7p2qx ")).toBe("K7P2QX")
    expect(normalizeCubeRoomCode("https://example.com/game/cube-count/K7P2QX")).toBe("K7P2QX")
    expect(normalizeCubeRoomCode("https://example.com/game/cube-count/k7p2qx/host?key=abc")).toBe("K7P2QX")
  })

  it("헷갈리는 글자(0, O, 1, I)나 길이가 틀리면 null", () => {
    expect(normalizeCubeRoomCode("K7P2Q0")).toBeNull()
    expect(normalizeCubeRoomCode("K7P2QXX")).toBeNull()
    expect(normalizeCubeRoomCode("")).toBeNull()
  })
})

describe("pileFromHeights", () => {
  it("빈 테두리를 잘라 더미로 만든다", () => {
    expect(pileFromHeights([[0, 0], [0, 2]])).toEqual({ width: 1, depth: 1, heights: [[2]], total: 2 })
  })

  it("없거나 비어 있으면 null", () => {
    expect(pileFromHeights(null)).toBeNull()
    expect(pileFromHeights([])).toBeNull()
    expect(pileFromHeights([[0]])).toBeNull()
  })
})

describe("cubePollInterval", () => {
  it("답을 받는 중이면 빠르게, 아니면 느리게", () => {
    expect(cubePollInterval({ revealed: false })).toBe(700)
    expect(cubePollInterval({ revealed: true })).toBe(3000)
    expect(cubePollInterval(null)).toBe(3000)
  })
})

describe("isFatalCubeError", () => {
  it("권한·방 없음만 치명적", () => {
    expect(isFatalCubeError("not_host")).toBe(true)
    expect(isFatalCubeError("room_not_found")).toBe(true)
    expect(isFatalCubeError("unknown")).toBe(false)
    expect(isFatalCubeError(null)).toBe(false)
  })
})

describe("formatDiff", () => {
  it("정답이면 null, 아니면 부호 붙인 차이", () => {
    expect(formatDiff(23, 23)).toBeNull()
    expect(formatDiff(25, 23)).toBe("+2")
    expect(formatDiff(20, 23)).toBe("-3")
  })
})
