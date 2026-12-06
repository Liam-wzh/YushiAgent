import { Markdown } from "@opencode/session-ui/markdown"
import { useDialog } from "@opencode/ui/context/dialog"
import { Dialog, DialogHeader, DialogTitleGroup } from "@opencode/ui/dialog"
import { Icon } from "@opencode/ui/icon"
import { For, onMount, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useYushi } from "./model"
import "./yushi.css"

export function YushiAnnouncementBell(props: { vertical?: boolean }) {
  const language = useLanguage()
  const yushi = useYushi()
  const dialog = useDialog()

  const open = () => {
    void dialog.show(() => <DialogYushiAnnouncements />)
  }

  return (
    <Show when={yushi.authenticated() && yushi.announcements().length > 0}>
      <Show
        when={props.vertical}
        fallback={
          <button
            type="button"
            class="yushi-bell-horizontal"
            onClick={open}
            title={language.t("yushi.announcements.open")}
            aria-label={language.t("yushi.announcements.open")}
          >
            <Icon name="bell" />
            <Show when={yushi.hasUnseenAnnouncement()}>
              <span class="yushi-bell-dot" aria-hidden="true" />
            </Show>
          </button>
        }
      >
        <button type="button" class="yushi-bell-vertical" onClick={open} title={language.t("yushi.announcements.open")}>
          <span class="flex min-w-0 items-center gap-2">
            <span class="relative flex shrink-0">
              <Icon name="bell" />
              <Show when={yushi.hasUnseenAnnouncement()}>
                <span class="yushi-bell-dot" aria-hidden="true" />
              </Show>
            </span>
            <span class="truncate">{language.t("yushi.announcements.title")}</span>
          </span>
          <Show when={yushi.hasUnseenAnnouncement()}>
            <span class="yushi-bell-new">{language.t("yushi.announcements.new")}</span>
          </Show>
        </button>
      </Show>
    </Show>
  )
}

export function DialogYushiAnnouncements() {
  const language = useLanguage()
  const yushi = useYushi()
  onMount(() => yushi.markAnnouncementsSeen())

  const announcementType = (type: string) => {
    const known = (["info", "warning", "error", "success"] as const).find((value) => value === type)

    return known ? language.t(`yushi.announcements.${known}`) : type
  }

  return (
    <Dialog size="tall" fit>
      <DialogHeader>
        <DialogTitleGroup
          title={language.t("yushi.announcements.title")}
          description={language.t("yushi.announcements.description")}
        />
      </DialogHeader>
      <div
        class="yushi-announcement-body"
        data-scrollable
        role="region"
        aria-label={language.t("yushi.announcements.title")}
        tabIndex={-1}
        autofocus
      >
        <Show
          when={yushi.announcements().length > 0}
          fallback={
            <div class="py-8 text-center text-12-regular text-v2-text-text-muted">
              {language.t("yushi.announcements.empty")}
            </div>
          }
        >
          <div class="flex flex-col gap-2">
            <For each={yushi.announcements()}>
              {(announcement) => (
                <article class="yushi-card flex flex-col gap-1.5 px-4 py-3">
                  <div class="flex items-center justify-between gap-2">
                    <span class="text-[11px] leading-4 tabular-nums text-v2-text-text-faint">
                      {announcement.publishDate}
                    </span>
                    <Show when={announcement.type}>
                      <span class="shrink-0 rounded-[4px] bg-v2-background-bg-layer-02 px-1.5 py-0.5 text-[10px] leading-3 text-v2-text-text-muted">
                        {announcementType(announcement.type)}
                      </span>
                    </Show>
                  </div>
                  <Markdown text={announcement.content} class="text-12-regular" />
                </article>
              )}
            </For>
          </div>
        </Show>
      </div>
    </Dialog>
  )
}
