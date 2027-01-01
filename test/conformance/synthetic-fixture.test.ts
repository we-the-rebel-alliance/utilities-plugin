// Direct tests for the programmatic Utilities synthetic fixture. No worker, CLI conformance command, real program,
// real timer, real session database, real speech engine, network, model or release is started here.
import { copyFileSync, cpSync, mkdtempSync, rmSync } from "node:fs"
import { createRequire } from "node:module"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { describe, expect, test } from "vitest"
import * as z from "zod"
import {
  isTrustedSyntheticFixture,
  syntheticProviderFixture,
  type SyntheticEffectInput,
  type SyntheticFetchRequest,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { createHandlers } from "../../src/handlers/index.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import {
  FIXTURE_REFERENCE,
  SYNTHETIC_NATIVE_MANIFEST,
  SYNTHETIC_RELEASE_URLS,
  SYNTHETIC_TARGET,
  createFixture,
  utilitiesAnswerAsk,
  utilitiesFixtureFetch,
  utilitiesSyntheticFixture,
} from "./synthetic-fixture.js"

const require = createRequire(import.meta.url)
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const neverProvider = new Proxy({} as Provider, { get: () => async () => { throw new Error("the schema check does not call the provider") } })
const handlers = createHandlers({ provider: neverProvider, manifest, version, hostVersion: "2.6.7", access: "all" })

function exposedReference() {
  return {
    plugin: FIXTURE_REFERENCE.plugin,
    accounts: FIXTURE_REFERENCE.accounts,
    state: FIXTURE_REFERENCE.state,
    inputs: FIXTURE_REFERENCE.inputs,
    expectedEffects: FIXTURE_REFERENCE.expectedEffects,
  }
}

function fieldsOf(fixture: SyntheticProviderFixture) {
  return {
    plugin: fixture.plugin,
    accounts: fixture.accounts,
    state: fixture.state,
    inputs: fixture.inputs,
    expectedEffects: fixture.expectedEffects,
  }
}

function contextFor(state: Record<string, unknown>, effects: SyntheticEffectInput[]): SyntheticProviderContext {
  return {
    state,
    credentials: {},
    recordEffect(input) {
      effects.push(input)
    },
  }
}

function requestOf(overrides: Partial<SyntheticFetchRequest> = {}): SyntheticFetchRequest {
  return {
    url: SYNTHETIC_RELEASE_URLS.nativeManifest,
    method: "GET",
    headers: {},
    body: "",
    json: null,
    ...overrides,
  }
}

describe("programmatic Utilities synthetic fixture identity", () => {
  test("captures the immutable reference before invoking the supplied factory and compares its trusted result", () => {
    const snapshot = structuredClone(FIXTURE_REFERENCE)
    expect(Object.isFrozen(FIXTURE_REFERENCE)).toBe(true)
    expect(Object.isFrozen(FIXTURE_REFERENCE.state)).toBe(true)
    expect(Object.isFrozen(FIXTURE_REFERENCE.inputs)).toBe(true)
    expect(Object.isFrozen(FIXTURE_REFERENCE.expectedEffects)).toBe(true)
    expect(FIXTURE_REFERENCE.plugin).toBe("utilities")
    expect(FIXTURE_REFERENCE.accounts).toEqual([])
    expect(manifest.accounts).toBeUndefined()
    expect(Object.keys(manifest.methods)).toHaveLength(37)
    expect(Object.keys(FIXTURE_REFERENCE.inputs).sort()).toEqual(
      Object.keys(manifest.methods)
        .filter((method) => manifest.methods[method]?.commits === undefined)
        .sort(),
    )
    for (const [method, input] of Object.entries(FIXTURE_REFERENCE.inputs)) {
      const item = manifest.methods[method]
      expect(item, method).toBeDefined()
      const parsed = z.fromJSONSchema(handlers[method]!.input as never).safeParse(input)
      expect(parsed.success, `${method} input is valid: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`).toBe(true)
    }
    expect(Object.keys(FIXTURE_REFERENCE.expectedEffects).sort()).toEqual(
      Object.keys(manifest.methods).filter((method) => manifest.methods[method]?.commits !== undefined).sort(),
    )
    for (const [method, effect] of Object.entries(FIXTURE_REFERENCE.expectedEffects)) {
      expect(effect["account"], method).toBe("default")
      expect(typeof effect["operation"], method).toBe("string")
      expect(typeof effect["target"], method).toBe("string")
      const state = effect["state"] as { readonly path: readonly string[] }
      expect(state.path.length, method).toBeGreaterThan(0)
      expect(state.path[0], method).toBe(method === "timer_set" || method === "timer_delete" ? "timers" : method === "speech_synthesize" ? "speechFiles" : "cache")
      expect(JSON.stringify(effect), method).not.toContain("real")
    }
    expect(FIXTURE_REFERENCE.state).toMatchObject({
      timers: { "fixture-existing": { name: "fixture-existing" } },
      sessions: { rows: [{ id: "ses_fixture_1" }, { id: "ses_fixture_2" }] },
      cache: { native: {}, speech: {} },
    })

    let seen: Record<string, unknown> | undefined
    let called = 0
    const fixture = createFixture((spec) => {
      called += 1
      expect(FIXTURE_REFERENCE, "reference is unchanged before the factory runs").toEqual(snapshot)
      const { answerAsk: ask, fetch: fetchAdapter, ...rest } = spec as SyntheticProviderFixtureSpec & Record<string, unknown>
      seen = structuredClone({ ...rest, answerAsk: typeof ask, fetch: typeof fetchAdapter })
      return syntheticProviderFixture(spec)
    })
    expect(called).toBe(1)
    expect(FIXTURE_REFERENCE, "reference is unchanged after the factory runs").toEqual(snapshot)
    expect(seen).toEqual({
      plugin: "utilities",
      accounts: [],
      state: snapshot.state,
      inputs: snapshot.inputs,
      expectedEffects: snapshot.expectedEffects,
      answerAsk: "function",
      fetch: "function",
    })
    expect(isTrustedSyntheticFixture(fixture)).toBe(true)
    expect(fieldsOf(fixture)).toEqual(exposedReference())
    expect(fixture.kind).toBe("synthetic-provider-fixture")
    expect(Object.isFrozen(fixture)).toBe(true)
    expect(utilitiesSyntheticFixture.plugin).toBe("utilities")
    expect(fieldsOf(utilitiesSyntheticFixture)).toEqual(exposedReference())
  })

  test("uses a separately loaded public factory graph and rejects wrong factory results or fake trust markers", async () => {
    const directory = mkdtempSync(join(tmpdir(), "utilities-236-factory-"))
    try {
      const source = require.resolve("@we-the-rebel-alliance/plugin-contract/conformance")
      copyFileSync(source, join(directory, "conformance.js"))
      cpSync(join(dirname(source), "chunks"), join(directory, "chunks"), { recursive: true })
      const separate = (await import(pathToFileURL(join(directory, "conformance.js")).href)) as {
        readonly syntheticProviderFixture: typeof syntheticProviderFixture
        readonly isTrustedSyntheticFixture: (value: unknown) => boolean
      }
      expect(separate.syntheticProviderFixture).not.toBe(syntheticProviderFixture)
      const fixture = createFixture(separate.syntheticProviderFixture)
      expect(fixture.plugin).toBe(FIXTURE_REFERENCE.plugin)
      expect(fieldsOf(fixture)).toEqual(exposedReference())
      expect(separate.isTrustedSyntheticFixture(fixture), "the separately loaded factory trusts its own result").toBe(true)
      expect(isTrustedSyntheticFixture(fixture), "the first factory module does not trust another module's result").toBe(false)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }

    const baseline = exposedReference()
    const fakeTrusted = createFixture((() => ({ kind: "synthetic-provider-fixture", ...baseline })) as never)
    expect(isTrustedSyntheticFixture(fakeTrusted)).toBe(false)
    const wrongCases: readonly { readonly label: string; readonly factory: (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture }[] = [
      {
        label: "missing kind",
        factory: () => ({ ...baseline }) as unknown as SyntheticProviderFixture,
      },
      {
        label: "wrong plugin",
        factory: (spec) => syntheticProviderFixture({ ...spec, plugin: "other" }),
      },
      {
        label: "widened accounts",
        factory: (spec) => syntheticProviderFixture({ ...spec, accounts: [{ alias: "work" }] }),
      },
      {
        label: "changed state",
        factory: (spec) => syntheticProviderFixture({ ...spec, state: { timers: {} } }),
      },
      {
        label: "changed inputs",
        factory: (spec) =>
          syntheticProviderFixture({
            ...spec,
            inputs: { ...spec.inputs, plan_timer_set: { ...spec.inputs?.["plan_timer_set"], name: "other" } },
          }),
      },
      {
        label: "changed expected effects",
        factory: (spec) =>
          syntheticProviderFixture({
            ...spec,
            expectedEffects: {
              ...spec.expectedEffects,
              timer_set: { ...spec.expectedEffects!["timer_set"]!, account: "other" },
            },
          }),
      },
    ]
    for (const entry of wrongCases) {
      expect(() => createFixture(entry.factory as never), entry.label).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    }
  })

  test("keeps newer-kit options and controlled status inputs opt-in and refuses authority options", () => {
    const options = { modules: { time: true, weather: true, speech: true }, stateRoot: "/synthetic/state" }
    const mcpStatus = { "utilities-fixture": { status: "connected" as const } }
    let capturedSpec: Record<string, unknown> | undefined
    const injected = createFixture(
      ((spec: SyntheticProviderFixtureSpec) => {
        capturedSpec = spec as unknown as Record<string, unknown>
        return syntheticProviderFixture(spec)
      }) as (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture,
      { options, mcpStatus },
    )
    expect(isTrustedSyntheticFixture(injected)).toBe(true)
    expect(capturedSpec?.["options"]).toEqual(options)
    expect(capturedSpec?.["mcpStatus"]).toEqual(mcpStatus)
    expect(fieldsOf(injected)).toEqual(exposedReference())
    options.stateRoot = "/changed"
    expect((capturedSpec?.["options"] as Record<string, string> | undefined)?.["stateRoot"]).toBe("/synthetic/state")

    let defaultSpec: Record<string, unknown> | undefined
    createFixture((spec) => {
      defaultSpec = spec as unknown as Record<string, unknown>
      return syntheticProviderFixture(spec)
    })
    expect(defaultSpec).not.toHaveProperty("options")
    expect(defaultSpec).not.toHaveProperty("mcpStatus")
    expect(Object.keys(defaultSpec ?? {}).sort()).toEqual(["accounts", "answerAsk", "expectedEffects", "fetch", "inputs", "plugin", "state"])

    const overloaded = createFixture({ options: { modules: { time: true } } })
    expect(isTrustedSyntheticFixture(overloaded)).toBe(true)
    expect(fieldsOf(overloaded)).toEqual(exposedReference())

    const invalidControls: readonly { readonly label: string; readonly make: () => unknown }[] = [
      { label: "null controls", make: () => createFixture(null as never) },
      { label: "array controls", make: () => createFixture([] as never) },
      { label: "unknown control key", make: () => createFixture({ permission: { allow: "*" } } as never) },
      { label: "null options", make: () => createFixture({ options: null as never }) },
      { label: "array options", make: () => createFixture({ options: [] as never }) },
      { label: "access option", make: () => createFixture({ options: { access: "all" } }) },
      { label: "accounts option", make: () => createFixture({ options: { accounts: {} } }) },
      { label: "allowUntestedHost option", make: () => createFixture({ options: { allowUntestedHost: true } }) },
      { label: "execution option", make: () => createFixture({ options: { execution: {} } }) },
      { label: "nested reserved option", make: () => createFixture({ options: { modules: { access: "all" } } }) },
      { label: "constructor option", make: () => createFixture({ options: { constructor: "x" } }) },
      { label: "null mcpStatus", make: () => createFixture({ mcpStatus: null as never }) },
      { label: "array mcpStatus", make: () => createFixture({ mcpStatus: [] as never }) },
      { label: "invalid mcp status", make: () => createFixture({ mcpStatus: { utilities: { status: "broken" } } as never }) },
      { label: "failed mcp status without error", make: () => createFixture({ mcpStatus: { utilities: { status: "failed" } } as never }) },
      { label: "failed mcp status with extra field", make: () => createFixture({ mcpStatus: { utilities: { status: "failed", error: "synthetic", extra: true } } as never }) },
      { label: "connected mcp status with extra field", make: () => createFixture({ mcpStatus: { utilities: { status: "connected", error: "synthetic" } } as never }) },
    ]
    for (const item of invalidControls) {
      expect(() => item.make(), item.label).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    }
  })
})

describe("the synthetic permission and fetch boundaries", () => {
  test("answers only declared Utilities actions with their exact resources", () => {
    const actions: readonly (readonly [string, readonly string[]])[] = [
      ["utilities.timer_set", ["default:time.timers.write"]],
      ["utilities.timer_delete", ["default:time.timers.delete"]],
      ["utilities.speech_synthesize", ["default:speech.synthesize"]],
      ["utilities.native_install", ["default:native.files"]],
      ["utilities.speech_install", ["default:speech.files"]],
      ["utilities.plan_timer_set", ["default:*"]],
      ["utilities.status", ["default:*"]],
    ]
    for (const [action, resources] of actions) {
      const ask = { action, resources: [...resources], probe: "refusal" as const }
      expect(utilitiesAnswerAsk(ask), action).toBe("deny")
      expect(ask).toEqual({ action, resources: [...resources], probe: "refusal" })
      for (const probe of ["normal", "approval", "repeat", "uncertain"] as const) {
        expect(utilitiesAnswerAsk({ action, resources: [...resources], probe }), `${action} ${probe}`).toBe("approve")
      }
    }
    const invalid: readonly unknown[] = [
      null,
      {},
      { action: "utilities.timer_set", resources: ["other:time.timers.write"], probe: "approval" },
      { action: "utilities.timer_set", resources: ["default:*"], probe: "approval" },
      { action: "other.timer_set", resources: ["default:time.timers.write"], probe: "approval" },
      { action: "mcp:foreign_server_tool", resources: ["default:*"], probe: "approval" },
      { action: "utilities.timer_set", resources: "default:time.timers.write", probe: "approval" },
      { action: "utilities.timer_set", resources: [1], probe: "approval" },
      { action: "utilities.timer_set", resources: ["default:time.timers.write"], probe: "bogus" },
      { action: "utilities.timer_set", resources: ["default:time.timers.write"], probe: "approval", extra: true },
    ]
    for (const ask of invalid) {
      expect(() => utilitiesAnswerAsk(ask as never), JSON.stringify(ask)).toThrow(/INPUT_INVALID/)
    }
  })

  test("validates every fetch request, serves the exact text manifest and refuses binary assets without effects", () => {
    const state = clone(FIXTURE_REFERENCE.state) as Record<string, unknown>
    const before = clone(state)
    const effects: SyntheticEffectInput[] = []
    const context = contextFor(state, effects)
    const attempts: SyntheticFetchRequest[] = []
    const tryFetch = (request: SyntheticFetchRequest) => {
      attempts.push(clone(request))
      return utilitiesFixtureFetch(request, context)
    }
    const manifestResponse = tryFetch(requestOf())
    expect(manifestResponse).toEqual({
      status: 200,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(SYNTHETIC_NATIVE_MANIFEST),
    })
    expect(JSON.parse(String(manifestResponse.body)).tag).toBe(`v0.0.14`)
    expect(SYNTHETIC_TARGET).toMatch(/^(?:linux-(?:x64|arm64)-gnu|darwin-(?:x64|arm64))$/u)

    const malformed: readonly { readonly label: string; readonly request: unknown; readonly pattern: RegExp }[] = [
      { label: "null request", request: null, pattern: /SYNTHETIC_FIXTURE_INVALID/ },
      { label: "array request", request: [], pattern: /SYNTHETIC_FIXTURE_INVALID/ },
      { label: "unknown extra field", request: { ...requestOf(), extra: null }, pattern: /SYNTHETIC_FIXTURE_INVALID/ },
      { label: "missing url", request: { ...requestOf(), url: undefined }, pattern: /SYNTHETIC_FIXTURE_INVALID/ },
      { label: "empty url", request: requestOf({ url: "   " }), pattern: /SYNTHETIC_FIXTURE_INVALID/ },
      { label: "post method", request: requestOf({ method: "POST" }), pattern: /INPUT_INVALID/ },
      { label: "body payload", request: requestOf({ body: "payload" }), pattern: /INPUT_INVALID/ },
      { label: "json payload", request: requestOf({ json: { a: 1 } }), pattern: /INPUT_INVALID/ },
      { label: "account alias", request: requestOf({ account: "work" }), pattern: /INPUT_INVALID/ },
      { label: "foreign server", request: requestOf({ url: "https://example.invalid/release" }), pattern: /INPUT_INVALID/ },
      { label: "foreign release host", request: requestOf({ url: "https://github.com/other/repo/releases/download/v0.0.14/native.json" }), pattern: /INPUT_INVALID/ },
      { label: "bad headers", request: { ...requestOf(), headers: [] }, pattern: /SYNTHETIC_FIXTURE_INVALID/ },
    ]
    for (const item of malformed) {
      expect(() => tryFetch(item.request as SyntheticFetchRequest), item.label).toThrow(item.pattern)
      expect(state, item.label).toEqual(before)
      expect(effects, item.label).toEqual([])
    }
    for (const url of [SYNTHETIC_RELEASE_URLS.nativeFiles["time-keep"], SYNTHETIC_RELEASE_URLS.speechFiles.engine]) {
      expect(() => tryFetch(requestOf({ url })), url).toThrow(/UNAVAILABLE/)
      expect(state).toEqual(before)
      expect(effects).toEqual([])
    }
    expect(attempts).toHaveLength(1 + malformed.length + 2)
    expect(attempts[0]?.url).toBe(SYNTHETIC_RELEASE_URLS.nativeManifest)
    expect(attempts[1]).toBeNull()

    const badContexts: readonly unknown[] = [
      null,
      {},
      { state: [], credentials: {}, recordEffect() {} },
      { state: {}, credentials: {}, recordEffect: undefined },
      { ...context, account: "other" },
    ]
    for (const invalid of badContexts) {
      expect(() => utilitiesFixtureFetch(requestOf(), invalid as never)).toThrow(/SYNTHETIC_FIXTURE_INVALID|INPUT_INVALID/)
    }
    expect(state).toEqual(before)
    expect(effects).toEqual([])
  })
})
