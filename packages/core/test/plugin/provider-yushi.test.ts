import { expect } from "bun:test"
import { Message, SystemPart } from "@opencode/ai/effect"
import { compileRequest } from "@opencode/ai/testing"
import { Agent } from "@opencode/core/agent"
import { Location } from "@opencode/core/location"
import { Model } from "@opencode/core/model"
import { ModelResolver } from "@opencode/core/model-resolver"
import { ModelsDev } from "@opencode/core/models-dev"
import { Plugin } from "@opencode/core/plugin"
import { PluginHost } from "@opencode/core/plugin/host"
import { YushiProviderPlugin } from "@opencode/core/plugin/provider/yushi"
import { Provider } from "@opencode/core/provider"
import { Session } from "@opencode/core/session"
import { SessionModelRequest } from "@opencode/core/session/model-request"
import { SessionModelTransport } from "@opencode/core/session/model-transport"
import { Variant } from "@opencode/core/variant"
import { Yushi } from "@opencode/core/yushi"
import { Effect, Layer } from "effect"
import { Socket } from "effect/socket"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(
  Layer.merge(PluginTestLayer, SessionModelTransport.layer.pipe(Layer.provide(Socket.layerWebSocketConstructorGlobal))),
)
const relayID = Provider.ID.make(Yushi.providerIDForGroup("test"))
const guidedLevels = ["yushi-prompt-low", "yushi-prompt-medium", "yushi-prompt-high"]

const native = [
  {
    id: "gpt-6.2-sol",
    provider: "openai",
    package: "@opencode/ai/providers/openai/chat",
    endpoints: ["openai-response"],
    levels: ["low", "medium", "high", "xhigh", "max"],
    variant: "xhigh",
    body: { reasoning: { effort: "xhigh" } },
  },
  {
    id: "claude-opus-5-5",
    provider: "anthropic",
    package: "@opencode/ai/providers/anthropic",
    endpoints: ["anthropic"],
    levels: ["low", "medium", "high", "xhigh", "max"],
    variant: "max",
    body: { thinking: { type: "adaptive" }, output_config: { effort: "max" } },
  },
  {
    id: "gemini-4-neon",
    provider: "google",
    package: "@opencode/ai/providers/google/interactions",
    endpoints: ["gemini"],
    levels: ["low", "medium", "high", "xhigh"],
    variant: "xhigh",
    body: { generationConfig: { thinkingConfig: { thinkingLevel: "xhigh", includeThoughts: true } } },
  },
  {
    id: "gemini-4-carbon",
    provider: "google",
    package: "@opencode/ai/providers/google/interactions",
    endpoints: ["gemini"],
    levels: ["low", "medium", "high"],
    variant: "high",
    body: { generationConfig: { thinkingConfig: { thinkingLevel: "high", includeThoughts: true } } },
  },
] as const

const compatible = {
  id: "other-chat-model",
  provider: "another-gateway",
  package: "@opencode/ai/providers/openai-compatible",
  endpoints: ["openai"],
  levels: ["medium", "high"],
}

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
          models: [...native, compatible, { id: "new-chat-model", endpoints: ["openai"] }].map((model) => ({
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

const upstream = Layer.mock(ModelsDev.Service, {
  get: () =>
    Effect.succeed(
      [...native, compatible].map((row) => {
        const provider = Provider.ID.make(row.provider)
        const model = { ...Model.Info.default(provider, Model.ID.make(row.id)), package: row.package }
        const variants = Variant.resolve(model, [{ type: "effort", values: row.levels }])

        return {
          info: { ...Provider.Info.empty(provider), package: row.package },
          models: [{ ...model, variants }],
          environment: [],
        }
      }),
    ),
})

it.effect("offers native effort for matching relay APIs and prompt guidance for an unlisted chat model", () =>
  Effect.gen(function* () {
    const plugins = yield* Plugin.Service
    const host = yield* PluginHost.make(plugins, YushiProviderPlugin.id)
    yield* YushiProviderPlugin.effect(host).pipe(Effect.provide(upstream))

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

      return { variants: model.variants.map((item) => item.id), encoded: yield* compileRequest(prepared.request) }
    })

    for (const row of native) {
      const selected = yield* request(row.id, row.variant)
      expect<readonly string[]>(selected.variants).toEqual([...row.levels, ...guidedLevels])
      expect(selected.encoded.body).toMatchObject(row.body)
    }

    const other = yield* request(compatible.id)
    expect<readonly string[]>(other.variants).toEqual(guidedLevels)

    const standard = yield* request("new-chat-model")
    const guided = yield* request("new-chat-model", "yushi-prompt-high")
    expect<readonly string[]>(guided.variants).toEqual(guidedLevels)
    expect(standard.encoded.body).toMatchObject({
      messages: [{ role: "system", content: "Use the project instructions." }, { role: "user" }],
    })
    expect(guided.encoded.body).toMatchObject({
      messages: [
        { role: "system", content: expect.stringContaining("Consider alternatives and edge cases") },
        { role: "user" },
      ],
    })
    expect(guided.encoded.body).not.toHaveProperty("reasoning_effort")

    // A saved prompt-guided choice still works when the model later gets native levels.
    const saved = yield* request("claude-opus-5-5", "yushi-prompt-high")
    expect(saved.encoded.body).toMatchObject({
      system: [
        { text: "Use the project instructions." },
        { text: expect.stringContaining("Consider alternatives and edge cases") },
      ],
      output_config: undefined,
    })
  }).pipe(Effect.provide(relay)),
)
