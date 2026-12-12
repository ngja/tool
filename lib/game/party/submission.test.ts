import { describe, expect, it } from "vitest"
import { formatSubmitTime, submissionRows } from "./submission"

describe("submissionRows", () => {
  const p = (id: string, first: number | null, opts: Partial<{ last: number; edits: number; in_round: boolean }> = {}) => ({
    id,
    name: id.toUpperCase(),
    in_round: opts.in_round ?? true,
    first_ms: first,
    last_ms: first === null ? null : (opts.last ?? first),
    edits: opts.edits ?? 0,
  })

  it("낸 사람은 처음 시각 순으로 순위, 같으면 이름순, 안 낸 사람은 아래에 대기", () => {
    const rows = submissionRows([p("c", null), p("b", 3200, { last: 9100, edits: 2 }), p("a", 2800), p("d", 3200)], false)
    expect(rows.map((r) => [r.id, r.rank, r.status])).toEqual([
      ["a", 1, "submitted"],
      ["b", 2, "submitted"],
      ["d", 3, "submitted"],
      ["c", null, "waiting"],
    ])
    expect(rows[1]).toMatchObject({ firstMs: 3200, lastMs: 9100, edits: 2 })
  })

  it("공개 뒤 안 낸 사람은 미제출", () => {
    expect(submissionRows([p("a", null)], true)[0].status).toBe("missing")
  })

  it("마감됐으면 공개 전이라도 미제출", () => {
    expect(submissionRows([p("a", null)], false, true)[0].status).toBe("missing")
    expect(submissionRows([p("a", null)], false, false)[0].status).toBe("waiting")
  })

  it("시간 칸이 아예 없으면(옛 서버) 안 낸 것으로 본다", () => {
    const old = { id: "a", name: "A", in_round: true, edits: 0 } as unknown as Parameters<typeof submissionRows>[0][number]
    expect(submissionRows([old], false)[0]).toMatchObject({ status: "waiting", rank: null })
  })

  it("이번 판 대상이 아닌 사람은 뺀다", () => {
    expect(submissionRows([p("a", 1000), p("b", null, { in_round: false })], false).map((r) => r.id)).toEqual(["a"])
  })

  it("빈 목록", () => expect(submissionRows([], true)).toEqual([]))
})

describe("formatSubmitTime", () => {
  it.each([
    [0, "0.0초"],
    [2849, "2.8초"],
    [2850, "2.9초"],
    [59949, "59.9초"],
    [59950, "1분 0.0초"],
    [65200, "1분 5.2초"],
    [125000, "2분 5.0초"],
  ])("%i → %s", (ms, text) => expect(formatSubmitTime(ms)).toBe(text))
})
