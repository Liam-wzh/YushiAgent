import { describe, expect, test } from "bun:test"
import { yushiErrorMessage } from "./messages"

describe("Yushi error messages", () => {
  test.each([
    {
      name: "a sign-in error from a running server",
      cause: new Error("账号或密码错误，登录失败"),
      key: "yushi.error.invalidCredentials",
    },
    {
      name: "an SDK error containing the server response",
      cause: new Error("Request failed", {
        cause: { body: { message: "无法刷新账户余额" } },
      }),
      key: "yushi.error.balanceFailed",
    },
    {
      name: "a local service error",
      cause: new Error("yushi.error.serviceStarting"),
      key: "yushi.error.serviceStarting",
    },
  ] as const)("returns a translation key for $name", (input) => {
    expect(yushiErrorMessage(input.cause, "yushi.error.connectionFailed")).toEqual({ key: input.key })
  })

  test("keeps the detail of an unrecognized upstream error", () => {
    expect(yushiErrorMessage(new Error("Payment declined by the bank"), "yushi.error.paymentFailed")).toEqual({
      key: "yushi.error.details",
      params: { message: "Payment declined by the bank" },
    })
  })

  test("uses a translation key when the failure has no readable message", () => {
    expect(yushiErrorMessage(undefined, "yushi.error.paymentFailed")).toEqual({ key: "yushi.error.paymentFailed" })
  })
})
