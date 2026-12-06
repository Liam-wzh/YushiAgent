import { define } from "@opencode/plugin/effect/plugin"
import { Model } from "@opencode/schema/model"
import { ModelsDev as ModelsDevSchema } from "@opencode/schema/models-dev"
import { Money } from "@opencode/schema/money"
import { Provider } from "@opencode/schema/provider"
import { Yushi as YushiSchema } from "@opencode/schema/yushi"
import { Effect, Stream } from "effect"
import { Bus } from "../../bus.js"
import { ModelsDev } from "../../models-dev.js"
import { Variant } from "../../variant.js"
import { Yushi, type SyncedGroup, type SyncedModel } from "../../yushi.js"
import type { PluginInternal } from "../internal.js"

const OPENAI_BASE_URL = `${Yushi.BASE_URL}/v1`
const GEMINI_BASE_URL = `${Yushi.BASE_URL}/v1beta`

function selectTransport(modelName: string, endpoints: readonly string[]): {
  readonly pkg: string
  readonly baseURL: string
  readonly canonical?: Provider.ID
  readonly family: string
} {
  const lower = modelName.toLowerCase()
  const epSet = new Set(endpoints.map((e) => e.toLowerCase()))

  if (lower.startsWith("claude")) {
    if (epSet.has("anthropic")) {
      return {
        pkg: "@opencode/ai/providers/anthropic-compatible",
        baseURL: OPENAI_BASE_URL,
        canonical: Provider.ID.anthropic,
        family: lower.includes("opus")
          ? "claude-opus"
          : lower.includes("haiku")
            ? "claude-haiku"
            : "claude-sonnet",
      }
    }
    return {
      pkg: "@opencode/ai/providers/openai-compatible",
      baseURL: OPENAI_BASE_URL,
      family: "claude",
    }
  }

  if (/^(gpt-|o1|o3|o4|codex|chatgpt)/.test(lower)) {
    if (epSet.has("openai-response")) {
      return {
        pkg: "@opencode/ai/providers/openai/responses",
        baseURL: OPENAI_BASE_URL,
        canonical: Provider.ID.openai,
        family: "gpt",
      }
    }
    return {
      pkg: "@opencode/ai/providers/openai/chat",
      baseURL: OPENAI_BASE_URL,
      canonical: Provider.ID.openai,
      family: "gpt",
    }
  }

  if (lower.startsWith("gemini")) {
    if (epSet.has("gemini")) {
      return {
        pkg: "@opencode/ai/providers/google",
        baseURL: GEMINI_BASE_URL,
        canonical: Provider.ID.google,
        family: "gemini",
      }
    }
    return {
      pkg: "@opencode/ai/providers/openai-compatible",
      baseURL: OPENAI_BASE_URL,
      family: "gemini",
    }
  }

  const family = lower.startsWith("deepseek")
    ? "deepseek"
    : lower.startsWith("glm")
      ? "glm"
      : lower.startsWith("kimi") || lower.startsWith("moonshot")
        ? "kimi"
        : lower.startsWith("minimax")
          ? "minimax"
          : lower.startsWith("grok")
            ? "grok"
            : lower.startsWith("qwen")
              ? "qwen"
              : lower.split(/[-_]/)[0] || "yushi"

  return {
    pkg: "@opencode/ai/providers/openai-compatible",
    baseURL: OPENAI_BASE_URL,
    family,
  }
}

function defaultLimitsForFamily(family: string, modelName: string): { context: number; output: number } {
  const lower = modelName.toLowerCase()
  if (family.startsWith("claude")) return { context: 200_000, output: 64_000 }
  if (family === "gemini") return { context: 1_000_000, output: 65_536 }
  if (family === "gpt") {
    if (lower.includes("astra")) return { context: 272_000, output: 128_000 }
    return { context: 400_000, output: 128_000 }
  }
  if (family === "kimi" || family === "minimax" || family === "glm") return { context: 200_000, output: 64_000 }
  if (family === "grok") return { context: 256_000, output: 64_000 }
  return { context: 128_000, output: 32_000 }
}

function computeModelCost(item: SyncedModel, groupRatio: number): Model.Cost[] {
  // In New API: quotaType === 0 is token ratio billing where ratio 1.0 = $2 / 1M input tokens
  if (item.quotaType !== 0) return []
  const inputPrice = Math.max(0, Math.round(item.modelRatio * groupRatio * 2 * 10000) / 10000)
  const outputPrice = Math.max(
    0,
    Math.round(inputPrice * (item.completionRatio > 0 ? item.completionRatio : 1) * 10000) / 10000,
  )
  return [
    {
      input: Money.USDPerMillionTokens.make(inputPrice),
      output: Money.USDPerMillionTokens.make(outputPrice),
      cache: {
        read: Money.USDPerMillionTokens.make(Math.round(inputPrice * 0.1 * 10000) / 10000),
        write: Money.USDPerMillionTokens.make(inputPrice),
      },
    },
  ]
}

function buildModelsForGroup(
  group: SyncedGroup,
  catalogIndex: ReadonlyMap<string, Model.Info>,
): Model.Info[] {
  const providerID = Provider.ID.make(group.providerID)
  return group.models.map((item) => {
    const modelID = Model.ID.make(item.id)
    const ref = catalogIndex.get(item.id.toLowerCase())
    const transport = selectTransport(item.id, item.endpoints)
    const fallbackLimits = defaultLimitsForFamily(transport.family, item.id)

    const supportsVision =
      ref?.capabilities.input.includes("image") ??
      /^(claude|gpt|o1|o3|o4|gemini|grok|kimi|glm-4v|qwen-vl)/i.test(item.id)

    const model = {
      id: modelID,
      modelID,
      providerID,
      ...(transport.canonical ? { canonical: transport.canonical } : {}),
      type: "chat",
      family: Model.Family.make(ref?.family ?? transport.family),
      name: item.id,
      package: transport.pkg,
      settings: {
        baseURL: transport.baseURL,
      },
      capabilities: {
        tools: ref?.capabilities.tools ?? true,
        input: supportsVision ? ["text", "image"] : ["text"],
        output: ["text"],
        ...(ref?.capabilities.temperature !== undefined ? { temperature: ref.capabilities.temperature } : {}),
      },
      variants: [],
      time: {
        released: ref?.time.released ?? Date.now(),
      },
      cost: computeModelCost(item, group.ratio),
      status: "active",
      enabled: true,
      limit: ref?.limit ?? fallbackLimits,
    } satisfies Model.Info

    if (!ref || ref.package === transport.pkg)
      return { ...model, variants: ref?.variants ?? [] }
    const openAITransports = ["@opencode/ai/providers/openai/chat", "@opencode/ai/providers/openai/responses"]
    if (!ref.package || !openAITransports.includes(ref.package) || !openAITransports.includes(transport.pkg))
      return model

    // Rebuild known effort settings for the gateway's endpoint rather than copying another protocol's options.
    const efforts = ref.variants.flatMap((variant) =>
      typeof variant.settings?.reasoningEffort === "string" ? [variant.settings.reasoningEffort] : [],
    )
    return { ...model, variants: Variant.resolve(model, [{ type: "effort", values: efforts }]) }
  })
}

function indexCatalogModels(snapshots: readonly ModelsDev.Snapshot[]): Map<string, Model.Info> {
  const map = new Map<string, Model.Info>()
  // Prefer official provider entries when indexing model capabilities
  const priority = new Set(["anthropic", "openai", "google", "deepseek", "moonshotai", "minimax", "zai", "xai"])
  for (const snap of snapshots) {
    const preferred = priority.has(snap.info.id)
    for (const model of snap.models) {
      const key = model.id.toLowerCase()
      if (!map.has(key) || preferred) {
        map.set(key, { ...model, package: model.package ?? snap.info.package })
      }
    }
  }
  return map
}

export const YushiProviderPlugin = define({
  id: "yushi.provider",
  effect: Effect.fn(function* (ctx) {
    const yushi = yield* Yushi.Service
    const modelsDev = yield* ModelsDev.Service
    const bus = yield* Bus.Service

    const state = {
      catalog: yield* yushi.catalog(),
      modelsIndex: indexCatalogModels(yield* modelsDev.get(false)),
    }

    yield* ctx.provider.transform((providers) => {
      if (!state.catalog.authenticated) return
      for (const group of state.catalog.groups) {
        const providerID = Provider.ID.make(group.providerID)
        const displayName = group.description ? `${group.name}  ${group.description}` : group.name
        providers.add({
          info: {
            id: providerID,
            name: displayName,
            activation: "enabled",
            package: "@opencode/ai/providers/openai-compatible",
            settings: {
              baseURL: OPENAI_BASE_URL,
            },
          },
          models: buildModelsForGroup(group, state.modelsIndex),
        })
      }
    })

    yield* bus.subscribe(YushiSchema.Event.Updated).pipe(
      Stream.runForEach(() =>
        Effect.gen(function* () {
          const next = yield* yushi.catalog()
          state.catalog = next
          yield* ctx.provider.reload()
          yield* ctx.model.reload()
        }),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )

    yield* bus.subscribe(ModelsDevSchema.Event.Refreshed).pipe(
      Stream.runForEach(() =>
        Effect.gen(function* () {
          state.modelsIndex = indexCatalogModels(yield* modelsDev.get(false))
          yield* ctx.provider.reload()
          yield* ctx.model.reload()
        }),
      ),
      Effect.forkScoped({ startImmediately: true }),
    )
  }),
} satisfies PluginInternal.InternalPlugin)
