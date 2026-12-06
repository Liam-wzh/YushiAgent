import { createSimpleContext } from "@opencode/ui/context"
import type { ServerYushiStatusOutput, ServerYushiTopupInfoOutput } from "@opencode/client/promise"
import { Schema } from "effect"
import { createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { usePlatform } from "@/runtime/platform/platform"
import { Persist, persisted } from "@/runtime/persistence/storage"
import { useServers } from "@/runtime/server/registry"
import { useServerCtx } from "@/runtime/server/runtime"
import { useLanguage } from "@/runtime/i18n/language"
import { showToast } from "@/shell/notifications/toast"

export type YushiStatus = ServerYushiStatusOutput

export type YushiTopupInfo = ServerYushiTopupInfoOutput

const SeenAnnouncements = Schema.Struct({
  userId: Schema.Number,
  announcementID: Schema.Number,
})

export function formatCNY(value: number | null | undefined, locale: string, digits = 2): string {
  const num = value != null && Number.isFinite(value) ? value : 0

  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "CNY",
    currencyDisplay: "narrowSymbol",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(num)
}

export const { use: useYushi, provider: YushiProvider } = createSimpleContext({
  name: "Yushi",
  gate: false,
  init: () => {
    const language = useLanguage()
    const servers = useServers()
    const platform = usePlatform()
    const serverCtx = useServerCtx(() => servers.list.find(servers.current) ?? servers.list[0])

    const [ready, setReady] = createSignal(false)
    const [status, setStatus] = createSignal<YushiStatus | undefined>(undefined)
    const [syncing, setSyncing] = createSignal(false)
    const [waitingOrderNo, setWaitingOrderNo] = createSignal<string | null>(null)

    const [seenAnnouncements, setSeenAnnouncements] = persisted(
      Persist.global("yushi.announcements.seen.v1"),
      SeenAnnouncements,
      { userId: 0, announcementID: 0 },
    )

    let payPollTimer: ReturnType<typeof setInterval> | undefined

    const stopPayPolling = () => {
      if (payPollTimer) {
        clearInterval(payPollTimer)
        payPollTimer = undefined
      }

      setWaitingOrderNo(null)
    }

    onCleanup(stopPayPolling)

    const api = () => serverCtx()?.sdk.api["server.yushi"]

    const fetchStatus = async () => {
      const client = api()

      if (!client) return undefined

      try {
        const res = await client.status()
        setStatus(res)
        setReady(true)

        return res
      } catch {
        setReady(true)

        return undefined
      }
    }

    // Subscribe to server status and SSE yushi.updated events
    createEffect(() => {
      const ctx = serverCtx()

      if (!ctx) return

      void fetchStatus()

      const unsub = ctx.sdk.event.on("yushi.updated", () => {
        void fetchStatus()
      })

      // Periodic lightweight balance refresh every 30s while authenticated
      const interval = setInterval(() => {
        if (document.visibilityState === "hidden") return

        if (!status()?.authenticated) return
        void ctx.sdk.api["server.yushi"]
          .sync({ full: false })
          .then(setStatus)
          .catch(() => {})
      }, 30_000)

      onCleanup(() => {
        unsub()
        clearInterval(interval)
      })
    })

    const login = async (username: string, password: string) => {
      const client = api()

      if (!client) throw new Error("yushi.error.serviceStarting")
      setSyncing(true)

      try {
        const next = await client.login({ username, password })
        setStatus(next)
        setReady(true)
        showToast({
          variant: "success",
          icon: "circle-check",
          title: language.t("yushi.login.success.title"),
          description: language.yushiCatalogSummary("yushi.login.success.description", {
            groups: next.groups.length,
            models: next.totalModels,
          }),
        })

        return next
      } finally {
        setSyncing(false)
      }
    }

    const logout = async () => {
      stopPayPolling()
      const client = api()

      if (!client) return
      setSyncing(true)

      try {
        const next = await client.logout()
        setStatus(next)
        showToast({
          title: language.t("yushi.logout.success"),
        })
      } finally {
        setSyncing(false)
      }
    }

    const refresh = async (full = false) => {
      const client = api()

      if (!client) return undefined
      setSyncing(true)

      try {
        const next = await client.sync({ full })
        setStatus(next)

        if (full) {
          showToast({
            variant: "success",
            icon: "circle-check",
            title: language.t("yushi.sync.success.title"),
            description: language.yushiCatalogSummary("yushi.sync.success.description", {
              balance: formatCNY(next.user?.balanceCNY, language.intl()),
              groups: next.groups.length,
              models: next.totalModels,
            }),
          })
        }

        return next
      } finally {
        setSyncing(false)
      }
    }

    const loadTopupInfo = async (): Promise<YushiTopupInfo | undefined> => {
      const client = api()

      if (!client) return undefined

      return await client.topup.info()
    }

    const calcPayable = async (amount: number): Promise<string | undefined> => {
      const client = api()

      if (!client) return undefined
      const res = await client.topup.amount({ amount })

      return res.payable
    }

    const startOnlineTopup = async (amount: number, paymentMethod: string) => {
      const client = api()

      if (!client) throw new Error("yushi.error.serviceStarting")
      const baselineBalance = status()?.user?.balanceCNY ?? 0
      const res = await client.topup.pay({ amount, paymentMethod })
      platform.openExternal(res.checkoutURL)

      stopPayPolling()
      setWaitingOrderNo(res.orderNo || "pending")
      let attempts = 0
      payPollTimer = setInterval(() => {
        attempts += 1

        if (attempts > 60) {
          stopPayPolling()

          return
        }

        const c = api()

        if (!c) return
        void c
          .sync({ full: false })
          .then((next) => {
            setStatus(next)
            const currentBalance = next.user?.balanceCNY ?? 0

            if (currentBalance > baselineBalance + 0.001) {
              stopPayPolling()
              showToast({
                variant: "success",
                icon: "circle-check",
                title: language.t("yushi.topUp.success.title"),
                description: language.t("yushi.topUp.success.description", {
                  amount: formatCNY(currentBalance, language.intl()),
                }),
              })
            }
          })
          .catch(() => {})
      }, 3000)

      return res
    }

    const redeemCode = async (key: string) => {
      const client = api()

      if (!client) throw new Error("yushi.error.serviceStarting")
      const res = await client.topup.redeem({ key })
      setStatus(res.status)
      showToast({
        variant: "success",
        icon: "circle-check",
        title: language.t("yushi.redeem.success.title"),
        description: language.t("yushi.redeem.success.description", {
          amount: formatCNY(res.addedCNY, language.intl()),
          balance: formatCNY(res.status.user?.balanceCNY, language.intl()),
        }),
      })

      return res
    }

    const authenticated = createMemo(() => Boolean(status()?.authenticated))
    const balanceCNY = createMemo(() => status()?.user?.balanceCNY ?? 0)
    const baseURL = createMemo(() => status()?.baseURL ?? "https://aixyushi.com")
    const announcements = createMemo(() => status()?.announcements ?? [])

    const latestAnnouncementID = createMemo(() =>
      announcements().reduce((latest, announcement) => Math.max(latest, announcement.id), 0),
    )

    const hasUnseenAnnouncement = createMemo(() => {
      const user = status()?.user

      if (!user || latestAnnouncementID() === 0) return false

      if (seenAnnouncements.userId !== user.id) return true

      return latestAnnouncementID() > seenAnnouncements.announcementID
    })

    const markAnnouncementsSeen = () => {
      const user = status()?.user

      if (!user) return

      setSeenAnnouncements({ userId: user.id, announcementID: latestAnnouncementID() })
    }

    return {
      ready,
      status,
      authenticated,
      balanceCNY,
      formatCNY: (value: number | null | undefined, digits = 2) => formatCNY(value, language.intl(), digits),
      baseURL,
      announcements,
      hasUnseenAnnouncement,
      markAnnouncementsSeen,
      syncing,
      waitingOrderNo,
      stopPayPolling,
      login,
      logout,
      refresh,
      loadTopupInfo,
      calcPayable,
      startOnlineTopup,
      redeemCode,
      openWebsite: (path = "") => platform.openExternal(`${baseURL()}${path}`),
    }
  },
})
