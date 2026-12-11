import { expect } from "bun:test"
import { Message, SystemPart } from "@opencode/ai/effect"
import { ProviderShared } from "@opencode/ai/internal"
import { compileRequest } from "@opencode/ai/testing"
import { Agent } from "@opencode/core/agent"
import { Location } from "@opencode/core/location"
import { Model } from "@opencode/core/model"
import { ModelResolver } from "@opencode/core/model-resolver"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { YushiProviderPlugin } from "@opencode/core/plugin/provider/yushi"
import { Provider } from "@opencode/core/provider"
import { Session } from "@opencode/core/session"
import { SessionModelRequest } from "@opencode/core/session/model-request"
import { SessionModelTransport } from "@opencode/core/session/model-transport"
import { Yushi } from "@opencode/core/yushi"
import { Effect, Layer } from "effect"
import { Socket } from "effect/socket"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(
  Layer.merge(PluginTestLayer, SessionModelTransport.layer.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal))),
)
const relayID = Provider.ID.make(Yushi.providerIDForGroup("test"))
const native = [
  {
    id: "gpt-6.2-sol",
    endpoints: ["openai-response"],
    api: "responses",
    levels: ["low", "medium", "high", "xhigh", "max"],
    variant: "xhigh",
    body: { reasoning: { effort: "xhigh" } },
  },
  {
    id: "gpt-5-mini",
    endpoints: ["openai"],
    api: "chat-completions",
    levels: ["minimal", "low", "medium", "high"],
    variant: "minimal",
    body: { reasoning_effort: "minimal" },
  },
  {
    id: "claude-opus-5-5",
    endpoints: ["anthropic"],
    api: "messages",
    levels: ["low", "medium", "high", "xhigh", "max"],
    variant: "max",
    body: { thinking: { type: "adaptive" }, output_config: { effort: "max" } },
  },
  {
    id: "gemini-4-neon",
    endpoints: ["gemini"],
    api: "generate-content",
    levels: ["low", "medium", "high", "xhigh"],
    variant: "xhigh",
    body: { generationConfig: { thinkingConfig: { thinkingLevel: "xhigh", includeThoughts: true } } },
  },
  {
    id: "gemini-2.5-flash",
    endpoints: ["gemini"],
    api: "generate-content",
    levels: ["none", "high", "max"],
    variant: "high",
    body: { generationConfig: { thinkingConfig: { thinkingBudget: 12_288, includeThoughts: true } } },
  },
  {
    id: "deepseek-v4.1-flash",
    endpoints: ["openai"],
    api: "chat-completions",
    levels: ["none", "low", "high", "max"],
    variant: "max",
    body: { reasoning_effort: "max" },
    overlay: { thinking: { type: "enabled" } },
  },
  {
    id: "glm-5.4",
    endpoints: ["openai"],
    api: "chat-completions",
    levels: ["low", "high", "max"],
    variant: "low",
    body: { thinking: { type: "enabled", clear_thinking: false }, reasoning_effort: "low" },
  },
  {
    id: "kimi-k3.1-pro",
    endpoints: ["openai"],
    api: "chat-completions",
    levels: ["low", "high", "max"],
    variant: "high",
    body: { reasoning_effort: "high" },
  },
  {
    id: "grok-4.7",
    endpoints: ["openai", "openai-response"],
    api: "responses",
    levels: ["low", "medium", "high", "xhigh"],
    variant: "xhigh",
    body: { reasoning: { effort: "xhigh" } },
  },
  {
    id: "qwen3.8-max",
    endpoints: ["openai"],
    api: "chat-completions",
    levels: ["none", "low", "medium", "xhigh"],
    variant: "xhigh",
    body: { enable_thinking: true, reasoning_effort: "xhigh" },
  },
  {
    id: "MiniMax-M3",
    endpoints: ["openai"],
    api: "chat-completions",
    levels: ["none", "thinking"],
    variant: "thinking",
    body: { thinking: { type: "adaptive" } },
  },
  {
    id: "mistral-medium-latest",
    endpoints: ["openai"],
    api: "mistral-chat",
    levels: ["none", "high"],
    variant: "high",
    body: { reasoning_effort: "high" },
  },
] as const

const withoutNative = [
  { id: "gemini-4-carbon", endpoints: ["openai"] },
  { id: "kimi-k2.7-code", endpoints: ["openai"] },
  { id: "new-chat-model", endpoints: ["openai"] },
]

const relay = Layer.mock(Yushi.Service, {
  keyForProvider: () => Effect.succeed("test-key"),
  catalog: () =>
    Effect.succeed({
      authenticated: true,
      revision: 1,
      quotaPerUnit: 500_000,
      groups: [
        {
          providerID: relayID,
          name: "Test",
          description: "",
          ratio: 1,
          sortOrder: 0,
          models: [...native, ...withoutNative].map((model) => ({
            id: model.id,
            endpoints: model.endpoints,
            quotaType: 0,
            modelRatio: 1,
            completionRatio: 1,
            modelPrice: 0,
          })),
        },
      ],
    }),
})

it.effect("uses the bundled native thinking controls for the relay API", () =>
  Effect.gen(function* () {
    const plugins = yield* Plugin.Service
    const host = yield* PluginHost.make(plugins, YushiProviderPlugin.id)
    yield* YushiProviderPlugin.effect(host)

    const models = yield* Model.Service
    const resolver = yield* ModelResolver.Service.pipe(Effect.provide(ModelResolver.layer))
    const requests = yield* SessionModelRequest.Service.pipe(Effect.provide(SessionModelRequest.layer))
    const sessions = yield* Session.Service
    const location = yield* Location.Service
    const session = yield* sessions.create({ location: Location.Ref.make({ directory: location.directory }) })

    const request = Effect.fnUntraced(function* (id: string, variant?: string) {
      const model = yield* models.get(relayID, Model.ID.make(id))
      if (!model) throw new Error(`Missing relay model ${id}`)
      const resolved = yield* resolver.resolveModel(
        model,
        variant === undefined ? undefined : Model.VariantID.make(variant),
      )
      const prepared = yield* requests.primary({
        session,
        agent: Agent.ID.make("build"),
        model: resolved,
        system: [SystemPart.make("Use the project instructions.")],
        messages: [Message.user("Check the result.")],
      })

      return {
        variant: resolved.ref.variant,
        variants: model.variants.map((item) => item.id),
        encoded: yield* compileRequest(prepared.request),
      }
    })

    for (const row of native) {
      const selected = yield* request(row.id, row.variant)
      expect<readonly string[]>(selected.variants).toEqual(row.levels)
      expect(selected.encoded.api).toBe(row.api)
      expect<string>(selected.encoded.model.id).toBe(row.id)
      expect(ProviderShared.baseURL(selected.encoded.model)).toBe(
        `${Yushi.BASE_URL}/${row.api === "generate-content" ? "v1beta" : "v1"}`,
      )
      expect(selected.encoded.body).toMatchObject(row.body)
      if ("overlay" in row) expect(selected.encoded.model.options?.http?.body).toEqual(row.overlay)
    }

    const disabled = yield* request("deepseek-v4.1-flash", "none")
    expect(disabled.encoded.model.options?.http?.body).toEqual({ thinking: { type: "disabled" } })
    expect(disabled.encoded.body).not.toHaveProperty("reasoning_effort")

    for (const row of withoutNative) {
      const standard = yield* request(row.id)
      expect(standard.variants).toEqual([])
    }

    const saved = yield* request("claude-opus-5-5", "yushi-prompt-high")
    expect(saved.variant).toBeUndefined()
    expect(saved.encoded.body).toMatchObject({ system: [{ text: "Use the project instructions." }] })
    expect(saved.encoded.body).toEqual((yield* request("claude-opus-5-5")).encoded.body)
  }).pipe(Effect.provide(relay)),
)
