import { Yushi } from "@opencode/schema/yushi"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { InvalidRequestError, ServiceUnavailableError } from "../errors.js"

export const YushiGroup = HttpApiGroup.make("server.yushi")
  .add(
    HttpApiEndpoint.get("yushi.status", "/api/yushi/status", {
      success: Schema.Struct({ data: Yushi.Status }),
      error: ServiceUnavailableError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.status",
        summary: "Get Yushi account status",
        description: "Return the current Yushi relay authentication state, live balance, and synced model groups.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("yushi.login", "/api/yushi/login", {
      payload: Yushi.LoginInput,
      success: Schema.Struct({ data: Yushi.Status }),
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.login",
        summary: "Sign in to Yushi relay",
        description: "Authenticate against aixyushi.com, provision hidden group API keys, and sync available models.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("yushi.logout", "/api/yushi/logout", {
      success: Schema.Struct({ data: Yushi.Status }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.logout",
        summary: "Sign out of Yushi relay",
        description: "Clear stored Yushi relay credentials and remove synced models.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("yushi.sync", "/api/yushi/sync", {
      payload: Yushi.SyncInput,
      success: Schema.Struct({ data: Yushi.Status }),
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.sync",
        summary: "Sync Yushi balance and models",
        description: "Refresh Yushi balance, or perform a full group token and model catalog sync.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("yushi.topup.info", "/api/yushi/topup/info", {
      success: Schema.Struct({ data: Yushi.TopupInfo }),
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.topup.info",
        summary: "Get Yushi topup options",
        description: "Return available online payment methods, preset amounts, and redemption status.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("yushi.topup.amount", "/api/yushi/topup/amount", {
      payload: Yushi.AmountInput,
      success: Schema.Struct({ data: Yushi.AmountResult }),
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.topup.amount",
        summary: "Calculate payable topup amount",
        description: "Calculate actual CNY payable amount for a requested topup quota unit.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("yushi.topup.pay", "/api/yushi/topup/pay", {
      payload: Yushi.PayInput,
      success: Schema.Struct({ data: Yushi.PayResult }),
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.topup.pay",
        summary: "Create online topup checkout",
        description: "Create an online topup order on aixyushi.com and return the direct checkout URL.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("yushi.topup.redeem", "/api/yushi/topup/redeem", {
      payload: Yushi.RedeemInput,
      success: Schema.Struct({ data: Yushi.RedeemResult }),
      error: [InvalidRequestError, ServiceUnavailableError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "yushi.topup.redeem",
        summary: "Redeem topup code",
        description: "Redeem a Yushi redemption code and return updated account balance.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "yushi" }))
