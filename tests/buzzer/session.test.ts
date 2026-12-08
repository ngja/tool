import { expect, test } from "vitest"
import { newAnonClient } from "./helpers"

test("익명 로그인으로 서로 다른 uid를 받는다", async () => {
  const a = await newAnonClient()
  const b = await newAnonClient()
  expect(a.uid).toMatch(/^[0-9a-f-]{36}$/)
  expect(a.uid).not.toBe(b.uid)
})
