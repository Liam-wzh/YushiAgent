export * as Yushi from "./yushi.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"

export const BASE_URL = "https://aixyushi.com"

/** Retired Yushi variant IDs that can still appear in saved selections. */
export const PromptEffort = Schema.Literals(["yushi-prompt-low", "yushi-prompt-medium", "yushi-prompt-high"]).annotate({
  identifier: "Yushi.PromptEffort",
})
export type PromptEffort = typeof PromptEffort.Type
export const isPromptEffort = Schema.is(PromptEffort)

export const Announcement = Schema.Struct({
  id: Schema.Number,
  content: Schema.String,
  publishDate: Schema.String,
  type: Schema.String,
}).annotate({ identifier: "Yushi.Announcement" })
export type Announcement = typeof Announcement.Type

export const GroupSummary = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  description: Schema.String,
  ratio: Schema.Number,
  modelCount: Schema.Number,
}).annotate({ identifier: "Yushi.GroupSummary" })
export type GroupSummary = typeof GroupSummary.Type

export const User = Schema.Struct({
  id: Schema.Number,
  username: Schema.String,
  displayName: Schema.String,
  email: Schema.String,
  group: Schema.String,
  quota: Schema.Number,
  usedQuota: Schema.Number,
  balanceCNY: Schema.Number,
  usedCNY: Schema.Number,
  affCode: Schema.String,
}).annotate({ identifier: "Yushi.User" })
export type User = typeof User.Type

export const Status = Schema.Struct({
  authenticated: Schema.Boolean,
  baseURL: Schema.String,
  systemName: Schema.String,
  quotaPerUnit: Schema.Number,
  user: Schema.NullOr(User),
  groups: Schema.Array(GroupSummary),
  totalModels: Schema.Number,
  announcements: Schema.Array(Announcement),
  syncedAt: Schema.NullOr(Schema.Number),
}).annotate({ identifier: "Yushi.Status" })
export type Status = typeof Status.Type

export const LoginInput = Schema.Struct({
  username: Schema.NonEmptyString,
  password: Schema.NonEmptyString,
}).annotate({ identifier: "Yushi.LoginInput" })
export type LoginInput = typeof LoginInput.Type

export const SyncInput = Schema.Struct({
  full: optional(Schema.Boolean),
}).annotate({ identifier: "Yushi.SyncInput" })
export type SyncInput = typeof SyncInput.Type

export const PayMethod = Schema.Struct({
  name: Schema.String,
  type: Schema.String,
  color: Schema.String,
}).annotate({ identifier: "Yushi.PayMethod" })
export type PayMethod = typeof PayMethod.Type

export const TopupInfo = Schema.Struct({
  enableOnlineTopup: Schema.Boolean,
  enableRedemption: Schema.Boolean,
  minTopup: Schema.Number,
  amountOptions: Schema.Array(Schema.Number),
  payMethods: Schema.Array(PayMethod),
  discount: Schema.Record(Schema.String, Schema.Number),
  topupLink: Schema.String,
}).annotate({ identifier: "Yushi.TopupInfo" })
export type TopupInfo = typeof TopupInfo.Type

export const AmountInput = Schema.Struct({
  amount: Schema.Number,
}).annotate({ identifier: "Yushi.AmountInput" })
export type AmountInput = typeof AmountInput.Type

export const AmountResult = Schema.Struct({
  amount: Schema.Number,
  payable: Schema.String,
}).annotate({ identifier: "Yushi.AmountResult" })
export type AmountResult = typeof AmountResult.Type

export const PayInput = Schema.Struct({
  amount: Schema.Number,
  paymentMethod: Schema.NonEmptyString,
}).annotate({ identifier: "Yushi.PayInput" })
export type PayInput = typeof PayInput.Type

export const PayResult = Schema.Struct({
  checkoutURL: Schema.String,
  orderNo: Schema.String,
  money: Schema.String,
}).annotate({ identifier: "Yushi.PayResult" })
export type PayResult = typeof PayResult.Type

export const RedeemInput = Schema.Struct({
  key: Schema.NonEmptyString,
}).annotate({ identifier: "Yushi.RedeemInput" })
export type RedeemInput = typeof RedeemInput.Type

export const RedeemResult = Schema.Struct({
  addedQuota: Schema.Number,
  addedCNY: Schema.Number,
  status: Status,
}).annotate({ identifier: "Yushi.RedeemResult" })
export type RedeemResult = typeof RedeemResult.Type

const Updated = ephemeral({
  type: "yushi.updated",
  schema: {
    authenticated: Schema.Boolean,
    balanceCNY: Schema.NullOr(Schema.Number),
    revision: Schema.Number,
  },
})

export const Event = {
  Updated,
  Definitions: inventory(Updated),
}
