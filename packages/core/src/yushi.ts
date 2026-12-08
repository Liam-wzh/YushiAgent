export * as Yushi from "./yushi.js"

import type { HttpMiddleware } from "@opencode/ai/internal"
import { Yushi as YushiSchema } from "@opencode/schema/yushi"
import { Money } from "@opencode/schema/money"
import { SessionEvent } from "@opencode/schema/session-event"
import { makeGlobalNode } from "@opencode/util/effect/app-node"
import { httpFetch } from "@opencode/util/effect/app-node-platform"
import { Context, Duration, Effect, Layer, Option, Schema, Semaphore, Stream } from "effect"
import { FetchHttpClient } from "effect/http"
import { Bus } from "./bus.js"
import { KV } from "./kv.js"

export const BASE_URL = YushiSchema.BASE_URL
export const PROVIDER_PREFIX = "yushi-"
const STORAGE_KEY = "yushi.auth.v1"
const TOKEN_NAME_PREFIX = "yushi-agent:"
const DEFAULT_QUOTA_PER_UNIT = 500_000
const HTTP_TIMEOUT_MS = 12_000
const CONSUMPTION_LOG_TYPE = 2

const PricingRatio = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))
const decodePricingRatio = Schema.decodeUnknownOption(PricingRatio)
const decodeConsumptionLog = Schema.decodeUnknownEffect(
  Schema.Struct({
    success: Schema.Literal(true),
    data: Schema.Struct({
      items: Schema.Array(
        Schema.Struct({
          type: Schema.Int,
          request_id: Schema.optionalKey(Schema.String),
          quota: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
          other: Schema.optionalKey(Schema.NullOr(Schema.String)),
        }),
      ),
    }),
  }),
)
const decodeSubscriptionCharge = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      billing_source: Schema.Literal("subscription"),
      subscription_consumed: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
    }),
  ),
)

const EXCLUDED_GROUPS = new Set(["生图", "视频"])
const NON_CHAT_ENDPOINTS = new Set(["image-generation", "openai-video", "video", "midjourney", "suno"])
const NON_CHAT_MODEL_RE = /^(gpt-image|dall-e|midjourney|mj_|flux|seedance|kling|sora|veo|wan\d|luma|cogvideo|hailuo|vidu)/i

const reasoningPrompts = {
  "yushi-prompt-low":
    "Use a lightweight approach. Focus on the essential steps and check the critical details before answering.",
  "yushi-prompt-medium":
    "Use a balanced approach. Consider plausible alternatives and verify the key assumptions and results before answering.",
  "yushi-prompt-high":
    "Work through the task carefully. Consider alternatives and edge cases, and verify your reasoning and results before answering.",
} satisfies Record<YushiSchema.PromptEffort, string>

export class AuthError extends Schema.TaggedError<AuthError>()("Yushi.AuthError", {
  message: Schema.String,
}) {}

export class RemoteError extends Schema.TaggedError<RemoteError>()("Yushi.RemoteError", {
  message: Schema.String,
}) {}

export interface SyncedModel {
  readonly id: string
  readonly endpoints: readonly string[]
  readonly quotaType: number
  readonly modelRatio: number
  readonly completionRatio: number
  readonly cacheReadRatio?: number
  readonly cacheWriteRatio?: number
  readonly modelPrice: number
}

export interface SyncedGroup {
  readonly providerID: string
  readonly name: string
  readonly description: string
  readonly ratio: number
  readonly sortOrder: number
  readonly models: readonly SyncedModel[]
}

export interface CatalogSnapshot {
  readonly authenticated: boolean
  readonly revision: number
  readonly quotaPerUnit: number
  readonly groups: readonly SyncedGroup[]
}

interface StoredState {
  username: string
  password: string
  userId: number
  accessToken: string
  accessExpiresAt: number
  refreshCookie: string
  quotaPerUnit: number
  systemName: string
  user: YushiSchema.User | null
  announcements: YushiSchema.Announcement[]
  groupKeys: Record<string, string>
  groups: SyncedGroup[]
  syncedAt: number | null
}

export interface Interface {
  readonly status: () => Effect.Effect<YushiSchema.Status, RemoteError>
  readonly catalog: () => Effect.Effect<CatalogSnapshot>
  readonly keyForProvider: (providerID: string) => Effect.Effect<string | undefined>
  readonly billedCost: (requestIDs: readonly string[]) => Effect.Effect<Money.USD | undefined>
  readonly login: (input: YushiSchema.LoginInput) => Effect.Effect<YushiSchema.Status, AuthError | RemoteError>
  readonly logout: () => Effect.Effect<YushiSchema.Status>
  readonly sync: (options?: { readonly full?: boolean }) => Effect.Effect<YushiSchema.Status, AuthError | RemoteError>
  readonly topupInfo: () => Effect.Effect<YushiSchema.TopupInfo, AuthError | RemoteError>
  readonly topupAmount: (amount: number) => Effect.Effect<YushiSchema.AmountResult, AuthError | RemoteError>
  readonly topupPay: (input: YushiSchema.PayInput) => Effect.Effect<YushiSchema.PayResult, AuthError | RemoteError>
  readonly topupRedeem: (key: string) => Effect.Effect<YushiSchema.RedeemResult, AuthError | RemoteError>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/Yushi") {}

export function providerIDForGroup(groupName: string): string {
  const utf8 = Buffer.from(groupName, "utf8").toString("hex")
  return `${PROVIDER_PREFIX}${utf8}`
}

export function isYushiProviderID(providerID: string): boolean {
  return providerID.startsWith(PROVIDER_PREFIX)
}

export function reasoningPrompt(providerID: string, variant: string | undefined) {
  if (isYushiProviderID(providerID) && YushiSchema.isPromptEffort(variant)) return reasoningPrompts[variant]
}

export function isRelayURL(url: string | undefined): boolean {
  return url !== undefined && URL.parse(url)?.origin === BASE_URL
}

/** Each prepared model call collects its own relay IDs, including Gemini responses continued over HTTP. */
export function captureBilling(billedCost: Interface["billedCost"]) {
  const requestIDs = new Set<string>()
  const http: HttpMiddleware = (request, execute) =>
    execute(request).pipe(
      Effect.tap((response) => {
        if (response.status < 200 || response.status >= 300 || !isRelayURL(response.request.url)) return Effect.void
        return Effect.sync(() => {
          requestIDs.add(response.headers["x-oneapi-request-id"]?.trim() ?? "")
        })
      }),
    )
  return {
    http,
    billedCost: Effect.suspend(() => {
      const ids = [...requestIDs]
      requestIDs.clear()
      return ids.length === 0 || ids.includes("") ? Effect.undefined : billedCost(ids)
    }),
  }
}

export function quotaToAmount(quota: number, quotaPerUnit: number): number {
  const unit = Number.isFinite(quotaPerUnit) && quotaPerUnit > 0 ? quotaPerUnit : DEFAULT_QUOTA_PER_UNIT
  return quota / unit
}

function roundCNY(quota: number, quotaPerUnit: number): number {
  return Math.round(quotaToAmount(quota, quotaPerUnit) * 100) / 100
}

function isChatModel(modelName: string, endpoints: readonly string[]): boolean {
  if (!modelName.trim()) return false
  if (NON_CHAT_MODEL_RE.test(modelName.trim())) return false
  for (const ep of endpoints) {
    if (NON_CHAT_ENDPOINTS.has(ep)) return false
  }
  return true
}

function computeGroupSortOrder(name: string, desc: string): number {
  if (desc.includes("不推荐")) return 900
  if (desc.includes("测试")) return 800
  if (desc.includes("强力推荐")) return 10
  if (desc.includes("推荐")) return 20
  const lower = name.toLowerCase()
  if (lower.includes("gpt") && lower.includes("pro")) return 30
  if (lower.includes("ccmax") || lower.includes("claude")) return 40
  if (lower.includes("gpt")) return 50
  if (lower.includes("gemini")) return 60
  if (lower.includes("kiro")) return 70
  if (lower.includes("deepseek")) return 80
  if (lower.includes("glm")) return 90
  if (lower.includes("kimi")) return 100
  if (lower.includes("minimax")) return 110
  if (lower.includes("grok")) return 120
  return 200
}

function extractCookieHeader(res: Response, fallback: string): string {
  const raw = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : []
  if (raw.length === 0) {
    const single = res.headers.get("set-cookie")
    if (!single) return fallback
    return single.split(";")[0] ?? fallback
  }
  const pairs = new Map<string, string>()
  if (fallback) {
    for (const part of fallback.split(";")) {
      const trimmed = part.trim()
      const eqIdx = trimmed.indexOf("=")
      if (eqIdx > 0) pairs.set(trimmed.slice(0, eqIdx), trimmed)
    }
  }
  for (const cookie of raw) {
    const first = cookie.split(";")[0]?.trim()
    if (!first) continue
    const eqIdx = first.indexOf("=")
    if (eqIdx > 0) pairs.set(first.slice(0, eqIdx), first)
  }
  return Array.from(pairs.values()).join("; ")
}

function emptyStatus(systemName = "余时·Yushi", quotaPerUnit = DEFAULT_QUOTA_PER_UNIT): YushiSchema.Status {
  return {
    authenticated: false,
    baseURL: BASE_URL,
    systemName,
    quotaPerUnit,
    user: null,
    groups: [],
    totalModels: 0,
    announcements: [],
    syncedAt: null,
  }
}

function toStatus(state: StoredState | undefined): YushiSchema.Status {
  if (!state || !state.user) return emptyStatus(state?.systemName, state?.quotaPerUnit)
  const groups: YushiSchema.GroupSummary[] = state.groups.map((g) => ({
    id: g.providerID,
    name: g.name,
    description: g.description,
    ratio: g.ratio,
    modelCount: g.models.length,
  }))
  const totalModels = state.groups.reduce((acc, g) => acc + g.models.length, 0)
  return {
    authenticated: true,
    baseURL: BASE_URL,
    systemName: state.systemName || "余时·Yushi",
    quotaPerUnit: state.quotaPerUnit || DEFAULT_QUOTA_PER_UNIT,
    user: state.user,
    groups,
    totalModels,
    announcements: state.announcements ?? [],
    syncedAt: state.syncedAt,
  }
}

function parseUser(raw: any, quotaPerUnit: number): YushiSchema.User {
  const quota = Number(raw?.quota ?? 0)
  const usedQuota = Number(raw?.used_quota ?? 0)
  return {
    id: Number(raw?.id ?? 0),
    username: String(raw?.username ?? ""),
    displayName: String(raw?.display_name || raw?.username || ""),
    email: String(raw?.email ?? ""),
    group: String(raw?.group ?? "default"),
    quota,
    usedQuota,
    balanceCNY: roundCNY(quota, quotaPerUnit),
    usedCNY: roundCNY(usedQuota, quotaPerUnit),
    affCode: String(raw?.aff_code ?? ""),
  }
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const kv = yield* KV.Service
    const bus = yield* Bus.Service
    const fetch = yield* FetchHttpClient.Fetch
    const lock = Semaphore.makeUnsafe(1)
    let revision = 1

    const fetchJson = async (url: string, init?: RequestInit) => {
      const timeout = AbortSignal.timeout(HTTP_TIMEOUT_MS)
      const res = await fetch(url, {
        ...init,
        headers: {
          Origin: BASE_URL,
          ...(init?.headers ?? {}),
        },
        signal: init?.signal ? AbortSignal.any([init.signal, timeout]) : timeout,
      })
      const text = await res.text()
      try {
        return { res, json: text ? JSON.parse(text) : {} }
      } catch {
        throw new Error(`Invalid response from Yushi server (HTTP ${res.status})`)
      }
    }

    const rawStored = yield* kv.get(STORAGE_KEY)
    let state: StoredState | undefined =
      rawStored && typeof rawStored === "object" && !Array.isArray(rawStored)
        ? (rawStored as unknown as StoredState)
        : undefined

    const persist = Effect.fnUntraced(function* (next: StoredState | undefined) {
      state = next
      if (!next) {
        yield* kv.remove(STORAGE_KEY)
      } else {
        yield* kv.set(STORAGE_KEY, next as unknown as KV.Value)
      }
    })

    const publishUpdate = Effect.fnUntraced(function* () {
      revision += 1
      yield* bus.publish(YushiSchema.Event.Updated, {
        authenticated: Boolean(state?.user),
        balanceCNY: state?.user ? state.user.balanceCNY : null,
        revision,
      })
    })

    const performPasswordLogin = async (username: string, password: string, prev?: StoredState, signal?: AbortSignal) => {
      const { res, json } = await fetchJson(`${BASE_URL}/api/user/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
        signal,
      })
      if (!res.ok || !json?.success || !json?.data?.access_token) {
        throw new AuthError({ message: String(json?.message || "账号或密码错误，登录失败") })
      }
      const refreshCookie = extractCookieHeader(res, prev?.refreshCookie ?? "")
      const quotaPerUnit = prev?.quotaPerUnit ?? DEFAULT_QUOTA_PER_UNIT
      const user = parseUser(json.data.user, quotaPerUnit)
      const next: StoredState = {
        username,
        password,
        userId: user.id,
        accessToken: String(json.data.access_token),
        accessExpiresAt: Number(json.data.access_expires_at ?? Math.floor(Date.now() / 1000) + 800),
        refreshCookie,
        quotaPerUnit,
        systemName: prev?.systemName ?? "余时·Yushi",
        user,
        announcements: prev?.announcements ?? [],
        groupKeys: prev?.userId === user.id ? { ...(prev.groupKeys ?? {}) } : {},
        groups: prev?.userId === user.id ? [...(prev.groups ?? [])] : [],
        syncedAt: prev?.syncedAt ?? null,
      }
      return next
    }

    const ensureValidToken = async (
      current: StoredState,
      forceRefresh = false,
      signal?: AbortSignal,
    ): Promise<StoredState> => {
      const nowSec = Math.floor(Date.now() / 1000)
      if (!forceRefresh && current.accessToken && current.accessExpiresAt - 60 > nowSec) {
        return current
      }
      if (current.refreshCookie) {
        try {
          const { res, json } = await fetchJson(`${BASE_URL}/api/user/auth/refresh`, {
            method: "POST",
            headers: { Cookie: current.refreshCookie },
            signal,
          })
          if (res.ok && json?.success && json?.data?.access_token) {
            return {
              ...current,
              accessToken: String(json.data.access_token),
              accessExpiresAt: Number(json.data.access_expires_at ?? nowSec + 800),
              refreshCookie: extractCookieHeader(res, current.refreshCookie),
            }
          }
        } catch {
          // Fall through to password re-login
        }
      }
      if (current.username && current.password) {
        return await performPasswordLogin(current.username, current.password, current, signal)
      }
      throw new AuthError({ message: "登录状态已失效，请重新登录余时账号" })
    }

    const authedRequest = async <T = any>(
      current: StoredState,
      path: string,
      init?: RequestInit,
    ): Promise<{ nextState: StoredState; json: T }> => {
      let active = await ensureValidToken(current, false, init?.signal ?? undefined)
      const makeHeaders = (s: StoredState) => ({
        Authorization: `Bearer ${s.accessToken}`,
        "New-Api-User": String(s.userId),
        ...(s.refreshCookie ? { Cookie: s.refreshCookie } : {}),
        ...(init?.body ? { "Content-Type": "application/json" } : {}),
        ...(init?.headers ?? {}),
      })
      let { res, json } = await fetchJson(`${BASE_URL}${path}`, {
        ...init,
        headers: makeHeaders(active),
      })
      if (res.status === 401 || json?.code === "AUTH_UNAUTHORIZED") {
        active = await ensureValidToken(active, true, init?.signal ?? undefined)
        const retry = await fetchJson(`${BASE_URL}${path}`, {
          ...init,
          headers: makeHeaders(active),
        })
        res = retry.res
        json = retry.json
      }
      return { nextState: active, json }
    }

    const syncFullInternal = async (initial: StoredState): Promise<StoredState> => {
      let current = initial

      // 1. Fetch public site status + user self + user groups + pricing in parallel
      const [statusRes, selfOut, groupsOut, pricingOut] = await Promise.all([
        fetchJson(`${BASE_URL}/api/status`).catch(() => ({ json: null })),
        authedRequest(current, "/api/user/self"),
        authedRequest(current, "/api/user/self/groups"),
        authedRequest(current, "/api/pricing"),
      ])
      current = selfOut.nextState

      const statusData = statusRes.json?.data
      const quotaPerUnit = Number(statusData?.quota_per_unit ?? current.quotaPerUnit ?? DEFAULT_QUOTA_PER_UNIT)
      const systemName = String(statusData?.system_name || current.systemName || "余时·Yushi")
      const announcements: YushiSchema.Announcement[] = Array.isArray(statusData?.announcements)
        ? statusData.announcements.slice(0, 5).map((a: any) => ({
            id: Number(a?.id ?? 0),
            content: String(a?.content ?? ""),
            publishDate: String(a?.publishDate ?? ""),
            type: String(a?.type ?? "info"),
          }))
        : current.announcements

      if (!selfOut.json?.success || !selfOut.json?.data) {
        throw new RemoteError({ message: String(selfOut.json?.message || "无法读取余时账户信息") })
      }
      const user = parseUser(selfOut.json.data, quotaPerUnit)

      const rawGroups: Record<string, { desc?: string; ratio?: number }> =
        groupsOut.json?.success && groupsOut.json?.data && typeof groupsOut.json.data === "object"
          ? groupsOut.json.data
          : {}

      const pricingList: any[] = Array.isArray(pricingOut.json?.data) ? pricingOut.json.data : []

      // Build group -> chat models map
      const groupModelsMap = new Map<string, SyncedModel[]>()
      for (const groupName of Object.keys(rawGroups)) {
        if (EXCLUDED_GROUPS.has(groupName)) continue
        groupModelsMap.set(groupName, [])
      }

      for (const item of pricingList) {
        const modelName = String(item?.model_name ?? "").trim()
        const endpoints: string[] = Array.isArray(item?.supported_endpoint_types)
          ? item.supported_endpoint_types.map(String)
          : ["openai"]
        if (!isChatModel(modelName, endpoints)) continue
        const enableGroups: string[] = Array.isArray(item?.enable_groups) ? item.enable_groups.map(String) : []
        const syncedModel: SyncedModel = {
          id: modelName,
          endpoints,
          quotaType: Number(item?.quota_type ?? 0),
          modelRatio: Option.getOrElse(decodePricingRatio(item?.model_ratio), () => 0),
          completionRatio: Option.getOrElse(decodePricingRatio(item?.completion_ratio), () => 1),
          cacheReadRatio: Option.getOrUndefined(decodePricingRatio(item?.cache_ratio)),
          cacheWriteRatio: Option.getOrUndefined(decodePricingRatio(item?.create_cache_ratio)),
          modelPrice: Number(item?.model_price ?? 0),
        }
        for (const groupName of enableGroups) {
          const bucket = groupModelsMap.get(groupName)
          if (bucket) bucket.push(syncedModel)
        }
      }

      const activeGroups: SyncedGroup[] = []
      for (const [groupName, models] of groupModelsMap.entries()) {
        if (models.length === 0) continue
        const meta = rawGroups[groupName] ?? {}
        const desc = String(meta.desc ?? "")
        const ratio = Option.getOrElse(decodePricingRatio(meta.ratio), () => 1)
        models.sort((a, b) => a.id.localeCompare(b.id))
        activeGroups.push({
          providerID: providerIDForGroup(groupName),
          name: groupName,
          description: desc,
          ratio,
          sortOrder: computeGroupSortOrder(groupName, desc),
          models,
        })
      }
      activeGroups.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, "zh-CN"))

      // 2. Ensure hidden unlimited API token exists for every active group
      const fetchAllTokens = async () => {
        const all: any[] = []
        let page = 1
        while (page <= 10) {
          const out = await authedRequest(current, `/api/token/?p=${page}&size=100`)
          current = out.nextState
          const items: any[] = Array.isArray(out.json?.data?.items)
            ? out.json.data.items
            : Array.isArray(out.json?.data)
              ? out.json.data
              : []
          all.push(...items)
          const total = Number(out.json?.data?.total ?? items.length)
          if (all.length >= total || items.length < 100) break
          page += 1
        }
        return all
      }

      let existingTokens = await fetchAllTokens()
      const findTokenForGroup = (groupName: string) => {
        const expectedName = `${TOKEN_NAME_PREFIX}${groupName}`
        return (
          existingTokens.find((t) => t.name === expectedName && t.group === groupName && t.status === 1) ??
          existingTokens.find((t) => t.group === groupName && t.status === 1 && t.unlimited_quota === true)
        )
      }

      const missingGroups = activeGroups.filter((g) => !findTokenForGroup(g.name))
      if (missingGroups.length > 0) {
        // Create missing tokens in batches of 4
        for (let i = 0; i < missingGroups.length; i += 4) {
          const chunk = missingGroups.slice(i, i + 4)
          await Promise.all(
            chunk.map(async (g) => {
              const out = await authedRequest(current, "/api/token/", {
                method: "POST",
                body: JSON.stringify({
                  name: `${TOKEN_NAME_PREFIX}${g.name}`.slice(0, 48),
                  remain_quota: 500_000,
                  expired_time: -1,
                  unlimited_quota: true,
                  model_limits_enabled: false,
                  model_limits: "",
                  allow_ips: "",
                  group: g.name,
                }),
              })
              current = out.nextState
            }),
          )
        }
        existingTokens = await fetchAllTokens()
      }

      const nextGroupKeys: Record<string, string> = { ...current.groupKeys }
      const needKeyFetch = activeGroups.filter((g) => {
        const token = findTokenForGroup(g.name)
        if (!token) return false
        return !nextGroupKeys[g.name]
      })

      for (let i = 0; i < needKeyFetch.length; i += 4) {
        const chunk = needKeyFetch.slice(i, i + 4)
        await Promise.all(
          chunk.map(async (g) => {
            const token = findTokenForGroup(g.name)
            if (!token?.id) return
            const out = await authedRequest(current, `/api/token/${token.id}/key`, {
              method: "POST",
            })
            current = out.nextState
            const rawKey = String(out.json?.data?.key ?? out.json?.data ?? "").trim()
            if (rawKey) {
              nextGroupKeys[g.name] = rawKey.startsWith("sk-") ? rawKey : `sk-${rawKey}`
            }
          }),
        )
      }

      const readyGroups = activeGroups.filter((g) => Boolean(nextGroupKeys[g.name]))

      return {
        ...current,
        quotaPerUnit,
        systemName,
        user,
        announcements,
        groupKeys: nextGroupKeys,
        groups: readyGroups,
        syncedAt: Date.now(),
      }
    }

    const syncBalanceInternal = async (initial: StoredState): Promise<StoredState> => {
      const selfOut = await authedRequest(initial, "/api/user/self")
      if (!selfOut.json?.success || !selfOut.json?.data) {
        throw new RemoteError({ message: String(selfOut.json?.message || "无法刷新账户余额") })
      }
      const user = parseUser(selfOut.json.data, selfOut.nextState.quotaPerUnit)
      return {
        ...selfOut.nextState,
        user,
      }
    }

    const mapUnknownError = (cause: unknown): AuthError | RemoteError => {
      if (cause instanceof AuthError || cause instanceof RemoteError) return cause
      const msg = cause instanceof Error ? cause.message : String(cause)
      return new RemoteError({ message: msg || "连接余时服务器失败" })
    }

    const readBilledQuota = Effect.fnUntraced(function* (requestID: string) {
      const current = state
      if (!current) return
      const query = new URLSearchParams({ request_id: requestID, type: String(CONSUMPTION_LOG_TYPE), page_size: "1" })
      const out = yield* Effect.tryPromise({
        try: (signal) => authedRequest<unknown>(current, `/api/log/self?${query}`, { signal }),
        catch: mapUnknownError,
      })
      if (out.nextState !== current && state === current) yield* persist(out.nextState)
      const page = yield* decodeConsumptionLog(out.json)
      // Check the ID even if the server accepted the filter; a recent charge might belong to another session.
      const log = page.data.items.find((log) => log.type === CONSUMPTION_LOG_TYPE && log.request_id === requestID)
      if (!log) return
      // New API's usage log shows the subscription debit when available and the wallet quota otherwise.
      const subscription = Option.getOrUndefined(decodeSubscriptionCharge(log.other))
      return subscription?.subscription_consumed ?? log.quota
    })

    const syncEffect = (options?: { readonly full?: boolean }) =>
      lock.withPermits(1)(
        Effect.gen(function* () {
          if (!state) return emptyStatus()
          const full = options?.full ?? state.groups.length === 0
          const updated = yield* Effect.tryPromise({
            try: () => (full ? syncFullInternal(state!) : syncBalanceInternal(state!)),
            catch: mapUnknownError,
          })
          const catalogChanged =
            full ||
            updated.user?.balanceCNY !== state.user?.balanceCNY ||
            updated.groups.length !== state.groups.length
          yield* persist(updated)
          if (catalogChanged) {
            yield* publishUpdate()
          }
          return toStatus(updated)
        }),
      )

    // Refresh live balance automatically after each recorded LLM usage event
    yield* bus.subscribe(SessionEvent.UsageRecorded).pipe(
      Stream.runForEach(() => syncEffect({ full: false }).pipe(Effect.catch(() => Effect.void))),
      Effect.forkScoped,
    )

    // Background refresh on startup if already logged in
    if (state?.user) {
      yield* syncEffect({ full: state.groups.length === 0 }).pipe(
        Effect.delay(Duration.seconds(1)),
        Effect.catch(() => Effect.void),
        Effect.forkScoped,
      )
    }

    return Service.of({
      status: () => Effect.sync(() => toStatus(state)),

      catalog: () =>
        Effect.sync(() => ({
          authenticated: Boolean(state?.user),
          revision,
          quotaPerUnit: state?.quotaPerUnit ?? DEFAULT_QUOTA_PER_UNIT,
          groups: state?.groups ?? [],
        })),

      keyForProvider: (providerID) =>
        Effect.sync(() => {
          if (!state || !isYushiProviderID(providerID)) return undefined
          const group = state.groups.find((g) => g.providerID === providerID)
          if (!group) return undefined
          return state.groupKeys[group.name]
        }),

      billedCost: (requestIDs) =>
        lock
          .withPermits(1)(
            Effect.gen(function* () {
              if (!state || requestIDs.length === 0) return
              const quotaPerUnit = state.quotaPerUnit
              let total = 0
              for (const requestID of requestIDs) {
                const first = yield* readBilledQuota(requestID)
                // The relay can write the consumption log just after sending the final stream event.
                const billed = first ?? (yield* readBilledQuota(requestID).pipe(Effect.delay("200 millis")))
                if (billed === undefined) return
                total += billed
              }
              return Money.USD.make(quotaToAmount(total, quotaPerUnit))
            }),
          )
          .pipe(
            Effect.timeoutOption("3 seconds"),
            Effect.map(Option.getOrUndefined),
            Effect.orElseSucceed(() => undefined),
          ),

      login: (input) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            const loggedIn = yield* Effect.tryPromise({
              try: () => performPasswordLogin(input.username.trim(), input.password, state),
              catch: mapUnknownError,
            })
            const synced = yield* Effect.tryPromise({
              try: () => syncFullInternal(loggedIn),
              catch: mapUnknownError,
            })
            yield* persist(synced)
            yield* publishUpdate()
            return toStatus(synced)
          }),
        ),

      logout: () =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            yield* persist(undefined)
            yield* publishUpdate()
            return emptyStatus()
          }),
        ),

      sync: syncEffect,

      topupInfo: () =>
        Effect.gen(function* () {
          if (!state) return yield* new AuthError({ message: "请先登录余时账号" })
          const out = yield* Effect.tryPromise({
            try: () => authedRequest(state!, "/api/user/topup/info"),
            catch: mapUnknownError,
          })
          yield* persist(out.nextState)
          const data = out.json?.data ?? {}
          const payMethods: YushiSchema.PayMethod[] = Array.isArray(data.pay_methods)
            ? data.pay_methods.map((m: any) => ({
                name: String(m?.name ?? m?.type ?? "在线支付"),
                type: String(m?.type ?? "alipay"),
                color: String(m?.color ?? "#1677ff"),
              }))
            : []
          const amountOptions: number[] = Array.isArray(data.amount_options)
            ? data.amount_options.map(Number).filter((n: number) => Number.isFinite(n) && n > 0)
            : [10, 20, 50, 100, 200, 500]
          const discount: Record<string, number> = {}
          if (data.discount && typeof data.discount === "object") {
            for (const [k, v] of Object.entries(data.discount)) {
              const num = Number(v)
              if (Number.isFinite(num)) discount[k] = num
            }
          }
          return {
            enableOnlineTopup: Boolean(data.enable_online_topup ?? payMethods.length > 0),
            enableRedemption: Boolean(data.enable_redemption ?? true),
            minTopup: Number(data.min_topup ?? 1),
            amountOptions,
            payMethods,
            discount,
            topupLink: `${BASE_URL}/console/topup`,
          }
        }),

      topupAmount: (amount) =>
        Effect.gen(function* () {
          if (!state) return yield* new AuthError({ message: "请先登录余时账号" })
          const out = yield* Effect.tryPromise({
            try: () =>
              authedRequest(state!, "/api/user/amount", {
                method: "POST",
                body: JSON.stringify({ amount }),
              }),
            catch: mapUnknownError,
          })
          yield* persist(out.nextState)
          if (out.json?.message !== "success" && !out.json?.data) {
            return yield* new RemoteError({ message: String(out.json?.message || "获取实付金额失败") })
          }
          return {
            amount,
            payable: String(out.json.data),
          }
        }),

      topupPay: (input) =>
        Effect.gen(function* () {
          if (!state) return yield* new AuthError({ message: "请先登录余时账号" })
          const out = yield* Effect.tryPromise({
            try: () =>
              authedRequest(state!, "/api/user/pay", {
                method: "POST",
                body: JSON.stringify({
                  amount: input.amount,
                  payment_method: input.paymentMethod,
                }),
              }),
            catch: mapUnknownError,
          })
          yield* persist(out.nextState)
          if (out.json?.message !== "success" || !out.json?.url) {
            return yield* new RemoteError({ message: String(out.json?.message || "发起充值订单失败") })
          }
          const rawUrl = String(out.json.url)
          const params = out.json?.data && typeof out.json.data === "object" ? out.json.data : {}
          const qs = new URLSearchParams()
          for (const [k, v] of Object.entries(params)) {
            if (v !== undefined && v !== null) qs.set(k, String(v))
          }
          const checkoutURL = qs.size > 0 ? `${rawUrl}${rawUrl.includes("?") ? "&" : "?"}${qs.toString()}` : rawUrl
          return {
            checkoutURL,
            orderNo: String(params.out_trade_no ?? ""),
            money: String(params.money ?? input.amount),
          }
        }),

      topupRedeem: (key) =>
        lock.withPermits(1)(
          Effect.gen(function* () {
            if (!state) return yield* new AuthError({ message: "请先登录余时账号" })
            const beforeQuota = state.user?.quota ?? 0
            const out = yield* Effect.tryPromise({
              try: () =>
                authedRequest(state!, "/api/user/topup", {
                  method: "POST",
                  body: JSON.stringify({ key: key.trim() }),
                }),
              catch: mapUnknownError,
            })
            if (!out.json?.success) {
              return yield* new RemoteError({ message: String(out.json?.message || "兑换码无效或已被使用") })
            }
            const addedQuota = Number(out.json?.data ?? 0)
            const refreshed = yield* Effect.tryPromise({
              try: () => syncBalanceInternal(out.nextState),
              catch: mapUnknownError,
            })
            yield* persist(refreshed)
            yield* publishUpdate()
            const effectiveAdded =
              addedQuota > 0 ? addedQuota : Math.max(0, (refreshed.user?.quota ?? beforeQuota) - beforeQuota)
            return {
              addedQuota: effectiveAdded,
              addedCNY: roundCNY(effectiveAdded, refreshed.quotaPerUnit),
              status: toStatus(refreshed),
            }
          }),
        ),
    })
  }),
)

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [KV.node, Bus.node, httpFetch],
})
