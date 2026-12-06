import { Button } from "@opencode/ui/button"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogBody, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Field } from "@opencode/ui/field"
import { Icon } from "@opencode/ui/icon"
import { SegmentedControl, SegmentedControlItem } from "@opencode/ui/segmented-control"
import { TextInput } from "@opencode/ui/text-input"
import { createEffect, createSignal, For, onMount, Show, type JSX } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useYushi, type YushiTopupInfo } from "./model"
import { yushiErrorMessage, type YushiMessage } from "./messages"
import "./yushi.css"

type AccountTab = "online" | "redeem" | "groups"

export function YushiAccountContent(props: { onClose?: () => void }) {
  const language = useLanguage()
  const yushi = useYushi()
  const [tab, setTab] = createSignal<AccountTab>("online")
  const [topupInfo, setTopupInfo] = createSignal<YushiTopupInfo | undefined>(undefined)
  const [amount, setAmount] = createSignal<number>(50)
  const [customAmount, setCustomAmount] = createSignal<string>("")
  const [payMethod, setPayMethod] = createSignal<string>("alipay")
  const [payable, setPayable] = createSignal<string>("")
  const [busyPay, setBusyPay] = createSignal(false)
  const [redeemKey, setRedeemKey] = createSignal("")
  const [busyRedeem, setBusyRedeem] = createSignal(false)
  const [feedback, setFeedback] = createSignal<(YushiMessage & { type: "error" | "ok" }) | null>(null)

  onMount(() => {
    void yushi
      .loadTopupInfo()
      .then((info) => {
        if (!info) return
        setTopupInfo(info)

        if (info.amountOptions.length > 0 && !info.amountOptions.includes(amount())) {
          setAmount(info.amountOptions[0] ?? 10)
        }

        if (info.payMethods.length > 0) {
          setPayMethod(info.payMethods[0]!.type)
        }

        if (!info.enableOnlineTopup && info.enableRedemption) {
          setTab("redeem")
        }
      })
      .catch(() => {})
  })

  const effectiveAmount = () => {
    const raw = customAmount().trim()

    if (raw) {
      const parsed = Number(raw)

      return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 0
    }

    return amount()
  }

  createEffect(() => {
    const amt = effectiveAmount()

    if (amt <= 0 || !yushi.authenticated()) {
      setPayable("")

      return
    }

    let cancelled = false

    const timer = setTimeout(() => {
      void yushi
        .calcPayable(amt)
        .then((val) => {
          if (!cancelled && val) setPayable(val)
        })
        .catch(() => {})
    }, 180)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  })

  const handlePay = async () => {
    const amt = effectiveAmount()
    const min = topupInfo()?.minTopup ?? 1

    if (amt < min) {
      setFeedback({
        type: "error",
        key: "yushi.error.minimumAmount",
        params: {
          get amount() {
            return yushi.formatCNY(min, 0)
          },
        },
      })

      return
    }

    setFeedback(null)
    setBusyPay(true)

    try {
      await yushi.startOnlineTopup(amt, payMethod())
      setFeedback({
        type: "ok",
        key: "yushi.topUp.checkoutOpened",
      })
    } catch (err) {
      setFeedback({
        type: "error",
        ...yushiErrorMessage(err, "yushi.error.paymentFailed"),
      })
    } finally {
      setBusyPay(false)
    }
  }

  const handleRedeem = async (e: SubmitEvent) => {
    e.preventDefault()
    const code = redeemKey().trim()

    if (!code) {
      setFeedback({ type: "error", key: "yushi.error.codeRequired" })

      return
    }

    setFeedback(null)
    setBusyRedeem(true)

    try {
      const res = await yushi.redeemCode(code)
      setRedeemKey("")
      setFeedback({
        type: "ok",
        key: "yushi.redeem.success",
        params: {
          get amount() {
            return yushi.formatCNY(res.addedCNY)
          },
        },
      })
    } catch (err) {
      setFeedback({
        type: "error",
        ...yushiErrorMessage(err, "yushi.error.invalidCode"),
      })
    } finally {
      setBusyRedeem(false)
    }
  }

  const handleLogout = async () => {
    await yushi.logout()
    props.onClose?.()
  }

  const user = () => yushi.status()?.user

  const paymentMethodName = (type: string, name: string) => {
    if (type === "alipay") return language.t("yushi.payment.alipay")

    if (type === "wxpay") return language.t("yushi.payment.wechat")

    return name || language.t("yushi.payment.online")
  }

  return (
    <div class="flex flex-col gap-4">
      <div class="yushi-card flex flex-wrap items-start justify-between gap-3 px-4 py-3">
        <div class="flex min-w-0 flex-col gap-1">
          <div class="flex min-w-0 flex-wrap items-center gap-x-2 text-12-regular text-v2-text-text-muted">
            <bdi class="truncate">{user()?.displayName || user()?.username || language.t("yushi.account.user")}</bdi>
            <Show when={user()?.email}>
              <span class="text-v2-text-text-faint">·</span>
              <bdi class="truncate">{user()?.email}</bdi>
            </Show>
          </div>
          <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <span class="text-[20px] font-[670] leading-7 tracking-[-0.02em] tabular-nums text-v2-text-text-base">
              <bdi>{yushi.formatCNY(user()?.balanceCNY)}</bdi>
            </span>
            <span class="text-12-regular text-v2-text-text-muted">
              {language.t("yushi.account.used", { amount: yushi.formatCNY(user()?.usedCNY) })}
            </span>
          </div>
          <div class="text-[11px] leading-4 text-v2-text-text-faint">
            {language.yushiCatalogSummary("yushi.account.catalog", {
              groups: yushi.status()?.groups.length ?? 0,
              models: yushi.status()?.totalModels ?? 0,
            })}
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-1">
          <Button
            type="button"
            variant="neutral"
            size="small"
            icon="refresh"
            disabled={yushi.syncing()}
            onClick={() => void yushi.refresh(true)}
          >
            {language.t(yushi.syncing() ? "yushi.account.syncing" : "yushi.account.refresh")}
          </Button>
          <Button type="button" variant="ghost-muted" size="small" onClick={() => yushi.openWebsite("/console")}>
            {language.t("yushi.account.console")}
            <Icon name="arrow-up-right" size="small" />
          </Button>
          <Button type="button" variant="ghost-muted" size="small" onClick={() => void handleLogout()}>
            {language.t("yushi.account.signOut")}
          </Button>
        </div>
      </div>

      <Show when={yushi.waitingOrderNo()}>
        <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border-[0.5px] border-v2-state-border-success bg-v2-state-bg-success px-3 py-2 text-12-regular text-v2-state-fg-success">
          <span>{language.t("yushi.topUp.waiting")}</span>
          <Button type="button" variant="neutral" size="small" onClick={() => void yushi.refresh(false)}>
            {language.t("yushi.topUp.refresh")}
          </Button>
        </div>
      </Show>

      <SegmentedControl
        class="yushi-account-tabs"
        value={tab()}
        onChange={(value) => {
          if (value !== "online" && value !== "redeem" && value !== "groups") return
          setFeedback(null)
          setTab(value)
        }}
      >
        <SegmentedControlItem value="online">{language.t("yushi.account.tabs.online")}</SegmentedControlItem>
        <SegmentedControlItem value="redeem">{language.t("yushi.account.tabs.redeem")}</SegmentedControlItem>
        <SegmentedControlItem value="groups">
          {language.plural("yushi.account.tabs.groups", yushi.status()?.groups.length ?? 0)}
        </SegmentedControlItem>
      </SegmentedControl>

      <Show when={feedback()}>
        {(msg) => (
          <div
            class="rounded-md border-[0.5px] px-3 py-2 text-12-regular"
            classList={{
              "border-v2-state-border-danger bg-v2-state-bg-danger text-v2-state-fg-danger": msg().type === "error",
              "border-v2-state-border-success bg-v2-state-bg-success text-v2-state-fg-success": msg().type === "ok",
            }}
          >
            {language.t(msg().key, msg().params)}
          </div>
        )}
      </Show>

      <Show when={tab() === "online"}>
        <div class="flex flex-col gap-4">
          <Field>
            <Field.Label>{language.t("yushi.topUp.amount")}</Field.Label>
            <div class="yushi-amount-grid">
              <For each={topupInfo()?.amountOptions ?? [10, 20, 50, 100, 200, 500]}>
                {(preset) => (
                  <button
                    type="button"
                    class="yushi-amount-chip"
                    data-selected={!customAmount().trim() && amount() === preset ? "" : undefined}
                    onClick={() => {
                      setCustomAmount("")
                      setAmount(preset)
                    }}
                  >
                    <bdi>{yushi.formatCNY(preset, 0)}</bdi>
                  </button>
                )}
              </For>
            </div>
          </Field>

          <Field>
            <Field.Label>{language.t("yushi.topUp.customAmount")}</Field.Label>
            <TextInput
              type="number"
              class="!w-full"
              appearance="large"
              min={topupInfo()?.minTopup ?? 1}
              step={1}
              placeholder={language.t("yushi.topUp.minimum", {
                amount: yushi.formatCNY(topupInfo()?.minTopup ?? 1, 0),
              })}
              value={customAmount()}
              onInput={(e) => setCustomAmount(e.currentTarget.value)}
            />
          </Field>

          <Show when={(topupInfo()?.payMethods.length ?? 0) > 0}>
            <Field>
              <Field.Label>{language.t("yushi.topUp.paymentMethod")}</Field.Label>
              <div class="flex flex-wrap gap-2">
                <For each={topupInfo()?.payMethods ?? []}>
                  {(m) => (
                    <button
                      type="button"
                      class="yushi-pay-method-chip"
                      data-selected={payMethod() === m.type ? "" : undefined}
                      onClick={() => setPayMethod(m.type)}
                    >
                      <span
                        class="yushi-pay-method-dot"
                        style={{ background: m.color || "var(--v2-text-text-accent)" }}
                      />
                      {paymentMethodName(m.type, m.name)}
                    </button>
                  )}
                </For>
              </div>
            </Field>
          </Show>

          <div class="flex flex-wrap items-center justify-between gap-3 border-t-[0.5px] border-v2-border-border-muted pt-4">
            <div class="text-12-regular text-v2-text-text-muted">
              {language.t("yushi.topUp.payable")}{" "}
              <span class="text-[15px] font-[670] tabular-nums text-v2-text-text-base">
                <bdi>{yushi.formatCNY(payable() ? Number(payable()) : effectiveAmount())}</bdi>
              </span>
            </div>
            <Button
              type="button"
              variant="submit"
              size="large"
              disabled={busyPay() || effectiveAmount() <= 0}
              onClick={() => void handlePay()}
            >
              {language.t(busyPay() ? "yushi.topUp.submitting" : "yushi.topUp.submit")}
            </Button>
          </div>
        </div>
      </Show>

      <Show when={tab() === "redeem"}>
        <form class="flex flex-col gap-4" onSubmit={(e) => void handleRedeem(e)}>
          <Field>
            <Field.Label>{language.t("yushi.redeem.label")}</Field.Label>
            <TextInput
              type="text"
              class="!w-full"
              appearance="large"
              placeholder={language.t("yushi.redeem.placeholder")}
              dir="ltr"
              value={redeemKey()}
              disabled={busyRedeem()}
              onInput={(e) => setRedeemKey(e.currentTarget.value)}
            />
          </Field>
          <div class="flex justify-end">
            <Button type="submit" variant="submit" size="large" disabled={busyRedeem() || !redeemKey().trim()}>
              {language.t(busyRedeem() ? "yushi.redeem.submitting" : "yushi.redeem.submit")}
            </Button>
          </div>
        </form>
      </Show>

      <Show when={tab() === "groups"}>
        <div class="yushi-group-grid">
          <For each={yushi.status()?.groups ?? []}>
            {(group) => (
              <div class="yushi-card flex min-w-0 flex-col gap-1 px-3 py-2.5">
                <div class="flex min-w-0 items-center justify-between gap-2">
                  <bdi class="truncate text-12-medium text-v2-text-text-base">{group.name}</bdi>
                  <span class="shrink-0 rounded-[4px] bg-v2-background-bg-layer-02 px-1.5 py-0.5 text-[11px] leading-4 tabular-nums text-v2-text-text-muted">
                    {language.plural("yushi.group.models", group.modelCount, {
                      ratio: group.ratio.toLocaleString(language.intl()),
                    })}
                  </span>
                </div>
                <Show when={group.description}>
                  <bdi class="truncate text-[11px] leading-4 text-v2-text-text-muted" title={group.description}>
                    {group.description}
                  </bdi>
                </Show>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  )
}

export function DialogYushiAccount() {
  const language = useLanguage()
  const dialog = useDialog()

  return (
    <Dialog size="large" fit>
      <DialogHeader>
        <DialogTitleGroup
          title={language.t("yushi.account.dialogTitle")}
          description={language.t("yushi.account.dialogDescription")}
        />
      </DialogHeader>
      <DialogBody class="yushi-account-dialog-body">
        <YushiAccountContent onClose={() => dialog.close()} />
      </DialogBody>
    </Dialog>
  )
}

export function SettingsYushiAccount(props: { headerAction?: JSX.Element }) {
  const language = useLanguage()

  return (
    <>
      <div class="settings-tab-header">
        <div class="settings-tab-header-row">
          <div class="flex min-w-0 flex-col gap-1">
            <h2 class="settings-tab-title">{language.t("yushi.account.title")}</h2>
            <span class="text-11-regular text-v2-text-text-muted">{language.t("yushi.account.description")}</span>
          </div>
          <div class="settings-tab-header-actions">{props.headerAction}</div>
        </div>
      </div>
      <div class="settings-tab-body settings-tab-body--sectioned">
        <YushiAccountContent />
      </div>
    </>
  )
}
