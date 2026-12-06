import type { dict } from "@/runtime/i18n/en"
import { formatServerError } from "@/runtime/server/errors"

export type YushiMessage = {
  key: Extract<keyof typeof dict, `yushi.error.${string}` | "yushi.topUp.checkoutOpened" | "yushi.redeem.success">
  params?: Record<string, string | number>
}

// These messages can also arrive from a running server built before the UI was localized.
const errors = [
  ["账号或密码错误，登录失败", "yushi.error.invalidCredentials"],
  ["登录状态已失效，请重新登录余时账号", "yushi.error.sessionExpired"],
  ["请先登录余时账号", "yushi.error.signInRequired"],
  ["无法读取余时账户信息", "yushi.error.accountFailed"],
  ["无法刷新账户余额", "yushi.error.balanceFailed"],
  ["连接余时服务器失败", "yushi.error.connectionFailed"],
  ["获取实付金额失败", "yushi.error.amountFailed"],
  ["发起充值订单失败", "yushi.error.paymentFailed"],
  ["兑换码无效或已被使用", "yushi.error.invalidCode"],
  ["本地服务正在启动中，请稍候重试", "yushi.error.serviceStarting"],
  ["服务未就绪", "yushi.error.serviceStarting"],
] as const satisfies readonly (readonly [string, YushiMessage["key"]])[]

export function yushiErrorMessage(cause: unknown, fallback: YushiMessage["key"]): YushiMessage {
  const message = formatServerError(cause, undefined, fallback)
  const key = errors.find((entry) => entry[0] === message || entry[1] === message)?.[1]

  if (key) return { key }

  if (message === fallback) return { key: fallback }

  return { key: "yushi.error.details", params: { message } }
}
