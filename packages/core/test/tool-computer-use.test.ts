import { describe, expect } from "bun:test"
import { Agent } from "@opencode/core/agent"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { Flag } from "@opencode/core/flag"
import { Permission } from "@opencode/core/permission"
import { Session } from "@opencode/core/session"
import { Tool } from "@opencode/core/tool"
import { ComputerUse } from "@opencode/core/tool/plugin/computer-use"
import { AppProcess } from "@opencode/util/process"
import { Effect, Layer } from "effect"
import { hostEnvironmentLayer } from "./fixture/environment"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity, toolNodeReplacements } from "./lib/tool"

const it = testEffect(AppNodeBuilder.build(Tool.node, toolNodeReplacements()))
const windowID = "win_notepad_123_456"

const register = (flag?: string, permissions = permissionLayer()) =>
  registerToolPlugin(ComputerUse.Plugin).pipe(
    Effect.provide(Flag.testLayer([], { overrides: flag })),
    Effect.provide(hostEnvironmentLayer),
    Effect.provide(permissions),
    Effect.provide(Layer.mock(AppProcess.Service, { run: () => Effect.die("unexpected native desktop access") })),
  )

describe("Computer Use", () => {
  it.effect("exposes native windows only with explicit opt-in on Windows", () =>
    Effect.gen(function* () {
      const registry = yield* Tool.Service
      yield* register("all")
      expect((yield* registry.list()).map((tool) => tool.id)).not.toContain("computer_windows_list")
      yield* register("computer_use")
      expect((yield* registry.list()).some((tool) => tool.id === "computer_windows_list")).toBe(
        process.platform === "win32",
      )
    }),
  )

  // The plugin deliberately does not register any desktop operations on other platforms.
  const windows = process.platform === "win32" ? it.effect : it.effect.skip
  windows("checks each operation and saves mouse and keyboard approvals together for one window", () =>
    Effect.gen(function* () {
      const requests: Permission.AssertInput[] = []
      const sessionID = Session.ID.make("ses_computer_use_test")
      const policy = Agent.Info.default(toolIdentity.agent).permissions
      yield* register(
        "computer_use",
        permissionLayer({
          assert: (request) => {
            requests.push(request)
            return Effect.fail(
              new Permission.BlockedError({ rules: policy, permission: request.action, resources: request.resources }),
            )
          },
        }),
      )
      const result = yield* executeTool(yield* Tool.Service, {
        sessionID,
        ...toolIdentity,
        call: { type: "tool-call", id: "call-computer", name: "computer_type", input: { windowID, text: "hello" } },
      })
      expect(result.status).toBe("error")

      const snapshot = yield* executeTool(yield* Tool.Service, {
        sessionID,
        ...toolIdentity,
        call: { type: "tool-call", id: "call-computer-snapshot", name: "computer_snapshot", input: { windowID } },
      })
      expect(snapshot.status).toBe("error")
      expect(requests).toEqual([
        expect.objectContaining({
          action: "computer",
          resources: [`type:${windowID}`],
          save: [`click:${windowID}`, `type:${windowID}`, `press:${windowID}`, `scroll:${windowID}`],
          sessionID,
        }),
        expect.objectContaining({
          action: "computer",
          resources: [`snapshot:${windowID}`],
          save: [`snapshot:${windowID}`],
          sessionID,
        }),
      ])
      expect(Permission.evaluate("computer", `type:${windowID}`, policy).effect).toBe("ask")
    }),
  )
})
