import { readFileSync } from "node:fs"
import type { Plugin } from "vite"
import manifest from "./manifest.json" with { type: "json" }

export function icons(channel: string): Plugin {
  const selected = channel === "beta" || channel === "prod" ? channel : "dev"
  const prefix = `icons/${selected}`
  const desktop = `../desktop/icons/${selected}`
  const favicon = "../ui/src/assets/favicon"

  const iconFiles = Object.entries({
    "favicon.ico": `${desktop}/icon.ico`,
    "apple-touch-icon.png": `${desktop}/ios/AppIcon-60x60@3x.png`,
    "web-app-manifest-192x192.png": `${desktop}/android/mipmap-xxxhdpi/ic_launcher.png`,
    "web-app-manifest-512x512.png": `${desktop}/icon.png`,
    "web-app-maskable-192x192.png": `${favicon}/web-app-maskable-192x192.png`,
    "web-app-maskable-512x512.png": `${favicon}/web-app-maskable-512x512.png`,
  }).map(([name, source]) => ({
    fileName: `${prefix}/${name}`,
    source: readFileSync(new URL(source, import.meta.url)),
    type: name.endsWith(".ico") ? "image/x-icon" : "image/png",
  }))

  // Vite's resolved `base`, such as `/opencode/` for `vite build --base=/opencode/`.
  let base = "/"

  const webManifest = () => ({
    fileName: "site.webmanifest",
    source: JSON.stringify({
      ...manifest,
      id: base,
      start_url: base,
      scope: base,
      icons: manifest.icons.map((icon) => ({ ...icon, src: `${base}${prefix}${icon.src}` })),
    }),
    type: "application/manifest+json",
  })

  const files = () => [...iconFiles, webManifest()]

  return {
    name: "opencode-app:icons",
    configResolved(config) {
      base = config.base
    },
    generateBundle() {
      files().forEach((file) => this.emitFile({ type: "asset", fileName: file.fileName, source: file.source }))
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const file = files().find((file) => `${base}${file.fileName}` === request.url?.split("?")[0])

        if (!file) return next()
        response.setHeader("Content-Type", file.type)
        response.end(file.source)
      })
    },
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        return html
          .replace("%OPENCODE_FAVICON%", `${base}${prefix}/favicon.ico`)
          .replace("%OPENCODE_APPLE_TOUCH_ICON%", `${base}${prefix}/apple-touch-icon.png`)
      },
    },
  }
}
