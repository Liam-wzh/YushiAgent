import { useDialog } from "@opencode/ui/context/dialog"
import { Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { DialogYushiAccount } from "./account-dialog"
import { useYushi } from "./model"
import "./yushi.css"

export function YushiBalancePill(props: { vertical?: boolean }) {
  const language = useLanguage()
  const yushi = useYushi()
  const dialog = useDialog()

  const openAccount = () => {
    void dialog.show(() => <DialogYushiAccount />)
  }

  const lowBalance = () => yushi.balanceCNY() < 2

  return (
    <Show when={yushi.authenticated()}>
      <Show
        when={props.vertical}
        fallback={
          <button
            type="button"
            class="yushi-pill-horizontal"
            onClick={openAccount}
            title={language.t("yushi.balance.title")}
          >
            <span class="yushi-pill-dot" data-low={lowBalance() ? "" : undefined} aria-hidden="true" />
            <bdi>{yushi.formatCNY(yushi.balanceCNY())}</bdi>
            <span class="yushi-pill-tag">{language.t("yushi.balance.topUp")}</span>
          </button>
        }
      >
        <button
          type="button"
          class="yushi-pill-vertical"
          onClick={openAccount}
          title={language.t("yushi.balance.title")}
        >
          <span class="flex min-w-0 items-center gap-2">
            <span class="yushi-pill-dot" data-low={lowBalance() ? "" : undefined} aria-hidden="true" />
            <span class="truncate font-[530]">
              {language.t("yushi.balance.label", { amount: yushi.formatCNY(yushi.balanceCNY()) })}
            </span>
          </span>
          <span class="yushi-pill-tag shrink-0">{language.t("yushi.balance.topUp")}</span>
        </button>
      </Show>
    </Show>
  )
}
