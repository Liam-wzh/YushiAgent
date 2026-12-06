import { Yushi } from "@opencode/core/yushi"
import { InvalidRequestError, ServiceUnavailableError } from "@opencode/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"

const mapYushiError = (error: Yushi.AuthError | Yushi.RemoteError) =>
  error instanceof Yushi.AuthError
    ? new InvalidRequestError({ message: error.message })
    : new ServiceUnavailableError({ message: error.message, service: "yushi" })

export const YushiHandler = HttpApiBuilder.group(Api, "server.yushi", (handlers) =>
  Effect.gen(function* () {
    return handlers
      .handle(
        "yushi.status",
        Effect.fnUntraced(function* () {
          const yushi = yield* Yushi.Service
          const data = yield* yushi
            .status()
            .pipe(Effect.mapError((err) => new ServiceUnavailableError({ message: err.message, service: "yushi" })))
          return { data }
        }),
      )
      .handle(
        "yushi.login",
        Effect.fnUntraced(function* (ctx) {
          const yushi = yield* Yushi.Service
          const data = yield* yushi.login(ctx.payload).pipe(Effect.mapError(mapYushiError))
          return { data }
        }),
      )
      .handle(
        "yushi.logout",
        Effect.fnUntraced(function* () {
          const yushi = yield* Yushi.Service
          return { data: yield* yushi.logout() }
        }),
      )
      .handle(
        "yushi.sync",
        Effect.fnUntraced(function* (ctx) {
          const yushi = yield* Yushi.Service
          const data = yield* yushi.sync(ctx.payload).pipe(Effect.mapError(mapYushiError))
          return { data }
        }),
      )
      .handle(
        "yushi.topup.info",
        Effect.fnUntraced(function* () {
          const yushi = yield* Yushi.Service
          const data = yield* yushi.topupInfo().pipe(Effect.mapError(mapYushiError))
          return { data }
        }),
      )
      .handle(
        "yushi.topup.amount",
        Effect.fnUntraced(function* (ctx) {
          const yushi = yield* Yushi.Service
          const data = yield* yushi.topupAmount(ctx.payload.amount).pipe(Effect.mapError(mapYushiError))
          return { data }
        }),
      )
      .handle(
        "yushi.topup.pay",
        Effect.fnUntraced(function* (ctx) {
          const yushi = yield* Yushi.Service
          const data = yield* yushi.topupPay(ctx.payload).pipe(Effect.mapError(mapYushiError))
          return { data }
        }),
      )
      .handle(
        "yushi.topup.redeem",
        Effect.fnUntraced(function* (ctx) {
          const yushi = yield* Yushi.Service
          const data = yield* yushi.topupRedeem(ctx.payload.key).pipe(Effect.mapError(mapYushiError))
          return { data }
        }),
      )
  }),
)
