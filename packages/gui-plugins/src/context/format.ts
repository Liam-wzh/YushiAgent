import { TokenUsage } from "@opencode/schema/token-usage"

export function formatCacheHitRate(tokens: TokenUsage.Info | undefined, locale: string) {
  const ratio = tokens && TokenUsage.cachedInputRatio(tokens)

  if (ratio === undefined) return "—"

  return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: ratio < 0.1 ? 2 : 1 }).format(ratio)
}

export function createSessionCostFormatter(locale: string) {
  const currency = (maximumFractionDigits: number) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "CNY",
      currencyDisplay: "narrowSymbol",
      minimumFractionDigits: 0,
      maximumFractionDigits,
    })

  // Match the relay's usage log precision, which shows fractions of a cent.
  const standard = currency(4)
  const small = currency(6)

  return (value: number) => (Math.abs(value) < 1 ? small : standard).format(value)
}

export function createSessionContextFormatter(locale: string) {
  // The fields luxon's DATETIME_MED preset passed to Intl; output is identical.
  const dateTime = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  })

  return {
    number(value: number | null | undefined) {
      if (value === undefined) return "—"

      if (value === null) return "—"

      return value.toLocaleString(locale)
    },
    percent(value: number | null | undefined) {
      if (value === undefined) return "—"

      if (value === null) return "—"

      return value.toLocaleString(locale) + "%"
    },
    time(value: number | undefined) {
      if (!value) return "—"

      return dateTime.format(value)
    },
  }
}
