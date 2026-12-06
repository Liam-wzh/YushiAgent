import { describe, expect, test } from "bun:test"
import { createRequire } from "node:module"
import { createRoot } from "solid-js"
import { createComponent } from "solid-js/web"
import { DESKTOP_NATIVE_LOCALES } from "./desktop-native"

// Compile the real providers with Solid's compiler so context and locale effects run as they do in Vite.
const require = createRequire(import.meta.url)

const solid = createRequire(require.resolve("vite-plugin-solid"))

const { transformSync } = solid("@babel/core")

Bun.plugin.clearAll()

Bun.plugin({
  name: "language-solid",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => ({
      contents: transformSync(await Bun.file(args.path).text(), {
        filename: args.path,
        presets: [solid.resolve("babel-preset-solid"), solid.resolve("@babel/preset-typescript")],
      }).code,
      loader: "js",
    }))
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }))
  },
})

const { PlatformProvider } = await import("@/runtime/platform/platform")

const { LanguageProvider, loadLocaleDict, localizedListParts, richTemplateParts, useLanguage } = await import(
  "./language"
)

describe("rich translations", () => {
  test("lets the translated phrase position a rich slot", () => {
    const names = { type: "names" }
    expect(richTemplateParts("Written by {{names}}", { names })).toEqual(["Written by ", names])
    expect(richTemplateParts("{{names}} tarafından yazıldı", { names })).toEqual([names, " tarafından yazıldı"])
  })

  test("keeps list elements intact while localizing punctuation", () => {
    const items = [{ id: 1 }, { id: 2 }, { id: 3 }]
    // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the check is that no element was stringified
    expect(localizedListParts("en", items).filter((part) => typeof part !== "string")).toEqual(items)
  })
})

describe("dictionaries", () => {
  test("are flat string maps in every locale", async () => {
    const modules = await Promise.all(
      DESKTOP_NATIVE_LOCALES.flatMap((locale) => [import(`./${locale}`), import(`../../../../ui/src/i18n/${locale}`)]),
    )

    const nested = modules.flatMap((module) =>
      // oxlint-disable-next-line anti-slop/no-runtime-typeof -- the check is that no value is nested
      Object.entries<unknown>(module.dict).filter(([, value]) => typeof value !== "string"),
    )

    expect(nested).toEqual([])
  })
})

describe("plural fallback", () => {
  test("uses the source language's plural rules through locale switches", async () => {
    const initialized = Promise.withResolvers<ReturnType<typeof useLanguage>>()

    const dispose = createRoot((dispose) => {
      createComponent(PlatformProvider, {
        value: { platform: "web", openExternal() {}, async restart() {}, async notify() {} },
        get children() {
          return createComponent(LanguageProvider, {
            locale: "en",
            get children() {
              initialized.resolve(useLanguage())

              return null
            },
          })
        },
      })

      return dispose
    })

    try {
      const language = await initialized.promise
      await Promise.all([loadLocaleDict("ja"), loadLocaleDict("ru"), loadLocaleDict("zh")])

      language.setLocale("ja")
      expect(language.plural("yushi.catalog.models", 1)).toBe("1 model")
      expect(language.yushiCatalogSummary("yushi.account.catalog", { groups: 1, models: 2 })).toBe(
        "Automatically synced 1 group · 2 models",
      )

      language.setLocale("ru")
      expect(language.plural("yushi.catalog.models", 21)).toBe("21 models")
      expect(language.plural("session.activity.subagents", 21)).toBe("21 субагент")
      expect(language.plural("session.activity.subagents", 2)).toBe("2 субагента")

      language.setLocale("zh")
      expect(language.yushiCatalogSummary("yushi.account.catalog", { groups: 1, models: 2 })).toBe(
        "已自动同步 1 个分组 · 2 个模型",
      )

      language.setLocale("en")
      expect(language.plural("yushi.catalog.models", 1)).toBe("1 model")
      expect(language.plural("yushi.catalog.models", 2)).toBe("2 models")
    } finally {
      dispose()
    }
  })
})
