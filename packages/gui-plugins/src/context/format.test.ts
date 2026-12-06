import { expect, test } from "bun:test"
import { createSessionCostFormatter } from "./format"

test("shows the relay's log precision for costs below and above one yuan", () => {
  const format = createSessionCostFormatter("en-US")

  expect(format(0.015352)).toBe("¥0.015352")
  expect(format(1.015352)).toBe("¥1.0154")
})
