import { Button } from "@opencode/ui/button"
import { Field } from "@opencode/ui/field"
import { Mark } from "@opencode/ui/logo"
import { TextInput } from "@opencode/ui/text-input"
import { createSignal, Show } from "solid-js"
import { useLanguage } from "@/runtime/i18n/language"
import { useYushi } from "./model"
import { yushiErrorMessage, type YushiMessage } from "./messages"
import "./yushi.css"

export function YushiLoginGate() {
  const language = useLanguage()
  const yushi = useYushi()
  const [username, setUsername] = createSignal("")
  const [password, setPassword] = createSignal("")
  const [error, setError] = createSignal<YushiMessage>()
  const [submitting, setSubmitting] = createSignal(false)

  const handleSubmit = async (event: SubmitEvent) => {
    event.preventDefault()
    const u = username().trim()
    const p = password()

    if (!u || !p) {
      setError({ key: "yushi.error.credentialsRequired" })

      return
    }

    setError(undefined)
    setSubmitting(true)

    try {
      await yushi.login(u, p)
      setPassword("")
    } catch (err) {
      setError(yushiErrorMessage(err, "yushi.error.invalidCredentials"))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <Show when={yushi.ready() && !yushi.authenticated()}>
      <div
        class="yushi-login-backdrop"
        data-tauri-drag-region
        role="dialog"
        aria-modal="true"
        aria-labelledby="yushi-login-heading"
      >
        <div class="yushi-login-card">
          <div class="yushi-login-brand">
            <Mark class="yushi-login-badge" />
            <h1 id="yushi-login-heading" class="yushi-login-title">
              {language.t("yushi.login.title")}
            </h1>
            <p class="yushi-login-subtitle">{language.t("yushi.login.description")}</p>
          </div>

          <form class="flex flex-col gap-4" onSubmit={(e) => void handleSubmit(e)}>
            <Field>
              <Field.Label>{language.t("yushi.login.username")}</Field.Label>
              <TextInput
                type="text"
                dir="auto"
                class="!w-full"
                appearance="large"
                autocomplete="username"
                placeholder={language.t("yushi.login.username.placeholder")}
                value={username()}
                disabled={submitting()}
                autofocus
                onInput={(e) => setUsername(e.currentTarget.value)}
              />
            </Field>

            <Field>
              <Field.Label>{language.t("yushi.login.password")}</Field.Label>
              <TextInput
                type="password"
                class="!w-full"
                appearance="large"
                autocomplete="current-password"
                placeholder={language.t("yushi.login.password.placeholder")}
                value={password()}
                disabled={submitting()}
                onInput={(e) => setPassword(e.currentTarget.value)}
              />
            </Field>

            <Show when={error()}>
              {(message) => (
                <div
                  class="rounded-md border-[0.5px] border-v2-state-border-danger bg-v2-state-bg-danger px-3 py-2 text-12-regular text-v2-state-fg-danger"
                  role="alert"
                >
                  {language.t(message().key, message().params)}
                </div>
              )}
            </Show>

            <Button type="submit" variant="submit" size="large" class="w-full" disabled={submitting()}>
              {language.t(submitting() ? "yushi.login.submitting" : "yushi.login.submit")}
            </Button>
          </form>

          <div class="flex items-center justify-between gap-2 border-t-[0.5px] border-v2-border-border-muted pt-3">
            <Button
              type="button"
              variant="ghost-muted"
              size="small"
              flush="start"
              onClick={() => yushi.openWebsite("/register")}
            >
              {language.t("yushi.login.register")}
            </Button>
            <Button
              type="button"
              variant="ghost-muted"
              size="small"
              flush="end"
              onClick={() => yushi.openWebsite("/reset")}
            >
              {language.t("yushi.login.forgotPassword")}
            </Button>
          </div>
        </div>
      </div>
    </Show>
  )
}
