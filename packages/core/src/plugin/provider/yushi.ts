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

const OPENAI_COMPATIBLE = "@opencode/ai/providers/openai-compatible"
const OPENAI_TRANSPORTS = new Set(["@opencode/ai/providers/openai/chat", "@opencode/ai/providers/openai/responses"])

const CHAT_TRANSPORTS = [
  { pattern: /^deepseek/, family: "deepseek", provider: "deepseek", pkg: "@opencode/ai/providers/deepseek" },
  { pattern: /^glm/, family: "glm", provider: "zai", pkg: "@opencode/ai/providers/zai/chat" },
  { pattern: /^(kimi|moonshot)/, family: "kimi", provider: "moonshotai", pkg: "@opencode/ai/providers/moonshot/chat" },
  { pattern: /^minimax/, family: "minimax", provider: "minimax", pkg: "@opencode/ai/providers/minimax/chat" },
  { pattern: /^(qwen|qwq|qvq)/, family: "qwen", provider: "alibaba", pkg: "@opencode/ai/providers/alibaba/chat" },
  { pattern: /^(mistral|magistral)/, family: "mistral", provider: "mistral", pkg: "@opencode/ai/providers/mistral" },
]

function selectTransport(
  modelName: string,
  endpoints: readonly string[],
): {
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
        family: lower.includes("opus") ? "claude-opus" : lower.includes("haiku") ? "claude-haiku" : "claude-sonnet",
      }
    }
    return {
      pkg: OPENAI_COMPATIBLE,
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
      pkg: OPENAI_COMPATIBLE,
      baseURL: OPENAI_BASE_URL,
      family: "gemini",
    }
  }

  if (lower.startsWith("grok") && epSet.has("openai-response")) {
    return {
      pkg: "@opencode/ai/providers/xai",
      baseURL: OPENAI_BASE_URL,
      canonical: Provider.ID.make("xai"),
      family: "grok",
    }
  }

  const chat = CHAT_TRANSPORTS.find((route) => route.pattern.test(lower))
  if (chat && epSet.has("openai")) {
    return { pkg: chat.pkg, baseURL: OPENAI_BASE_URL, canonical: Provider.ID.make(chat.provider), family: chat.family }
  }

  if (chat?.provider === "minimax" && epSet.has("anthropic")) {
    return {
      pkg: "@opencode/ai/providers/minimax/messages",
      baseURL: OPENAI_BASE_URL,
      canonical: Provider.ID.make("minimax"),
      family: "minimax",
    }
  }

  return {
    pkg: OPENAI_COMPATIBLE,
    baseURL: OPENAI_BASE_URL,
    family: chat?.family ?? (lower.split(/[-_]/)[0] || "yushi"),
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

function computeModelCost(item: SyncedModel, groupRatio: number, quotaPerUnit: number): Model.Cost[] {
  // Estimate from the relay's basic token rates when the consumption log is unavailable.
  if (item.quotaType !== 0) return []
  const inputPrice = Yushi.quotaToAmount(item.modelRatio * groupRatio * 1_000_000, quotaPerUnit)
  return [
    {
      input: Money.USDPerMillionTokens.make(inputPrice),
      output: Money.USDPerMillionTokens.make(inputPrice * item.completionRatio),
      cache: {
        read: Money.USDPerMillionTokens.make(inputPrice * (item.cacheReadRatio ?? 1)),
        write: Money.USDPerMillionTokens.make(inputPrice * (item.cacheWriteRatio ?? 1.25)),
      },
    },
  ]
}

function buildModelsForGroup(
  group: SyncedGroup,
  catalogIndex: ReadonlyMap<string, readonly Model.Info[]>,
  quotaPerUnit: number,
): Model.Info[] {
  const providerID = Provider.ID.make(group.providerID)
  return group.models.map((item) => {
    const modelID = Model.ID.make(item.id)
    const transport = selectTransport(item.id, item.endpoints)
    const key = item.id.toLowerCase()
    const candidates = catalogIndex.get(key) ?? []
    // DeepSeek's catalog uses the stable name for its V4.1 Flash endpoint.
    const alias = key === "deepseek-v4.1-flash" ? catalogIndex.get("deepseek-flash") : undefined
    const ref =
      candidates.find((model) => model.providerID === transport.canonical) ??
      alias?.find((model) => model.providerID === transport.canonical) ??
      candidates.find((model) => model.package === transport.pkg) ??
      candidates[0]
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
      cost: computeModelCost(item, group.ratio, quotaPerUnit),
      status: "active",
      enabled: true,
      limit: ref?.limit ?? fallbackLimits,
    } satisfies Model.Info

    return { ...model, variants: nativeVariants(model, ref) }
  })
}

function nativeVariants(model: Model.Info, ref: Model.Info | undefined): Model.Info["variants"] {
  // Chat-compatible endpoints do not imply support for a vendor's reasoning parameters.
  if (!ref?.package || !model.package || model.package === OPENAI_COMPATIBLE) return []
  // Both Anthropic packages use the same Messages request settings.
  if (
    ref.package === model.package ||
    (ref.package === "@opencode/ai/providers/anthropic" &&
      model.package === "@opencode/ai/providers/anthropic-compatible")
  ) {
    return ref.variants
  }

  // MiniMax M3 uses the same thinking toggle on Messages and Chat Completions.
  if (
    ref.package === "@opencode/ai/providers/minimax/messages" &&
    model.package === "@opencode/ai/providers/minimax/chat"
  ) {
    return ref.variants
  }

  // The relay serves GenerateContent, which nests these levels under thinkingConfig.
  if (
    ref.package === "@opencode/ai/providers/google/interactions" &&
    model.package === "@opencode/ai/providers/google"
  ) {
    // Named levels come from the model catalog. Interactions-only toggle aliases have different IDs.
    const levels = ref.variants
      .filter((variant) => variant.settings?.thinkingLevel === variant.id)
      .map((variant) => variant.id)
    return Variant.resolve(model, [{ type: "effort", values: levels }])
  }

  // Rebuild OpenAI effort settings for the relay's API instead of copying them across protocols.
  if (OPENAI_TRANSPORTS.has(ref.package) && OPENAI_TRANSPORTS.has(model.package)) {
    const efforts = ref.variants.flatMap((variant) =>
      typeof variant.settings?.reasoningEffort === "string" ? [variant.settings.reasoningEffort] : [],
    )
    return Variant.resolve(model, [{ type: "effort", values: efforts }])
  }

  return []
}

function indexCatalogModels(snapshots: readonly ModelsDev.Snapshot[]): Map<string, Model.Info[]> {
  const map = new Map<string, Model.Info[]>()
  for (const snap of snapshots) {
    for (const model of snap.models) {
      if (model.type !== undefined && model.type !== "chat") continue
      const key = model.id.toLowerCase()
      const matches = map.get(key) ?? []
      matches.push(model.package ? model : { ...model, package: snap.info.package })
      map.set(key, matches)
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
            package: OPENAI_COMPATIBLE,
            settings: {
              baseURL: OPENAI_BASE_URL,
            },
          },
          models: buildModelsForGroup(group, state.modelsIndex, state.catalog.quotaPerUnit),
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
