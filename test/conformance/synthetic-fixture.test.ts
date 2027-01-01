// Direct tests for the programmatic Utilities synthetic fixture. No worker, CLI conformance command, real program,
// real timer, real session database, real speech engine, network, model or release is started here.
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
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

type Json = Record<string, any>
const require = createRequire(import.meta.url)
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const canonical = (value: unknown): string =>
  value === null || typeof value !== "object"
    ? JSON.stringify(value)
    : Array.isArray(value)
      ? `[${value.map(canonical).join(",")}]`
      : `{${Object.entries(value as Json)
          .filter(([, entry]) => entry !== undefined)
          .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
          .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
          .join(",")}}`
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

function freezeValue(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return value
  for (const child of Object.values(value as Record<string, unknown>)) freezeValue(child)
  return Object.freeze(value)
}

function manualFixture(
  overrides: Record<string, unknown> = {},
  mode: { readonly writable?: boolean; readonly extensibleRoot?: boolean; readonly mutableState?: boolean; readonly hidden?: boolean; readonly symbol?: boolean; readonly extra?: boolean } = {},
) {
  const fixture: Record<string, unknown> = {
    kind: "synthetic-provider-fixture",
    plugin: clone(FIXTURE_REFERENCE.plugin),
    accounts: clone(FIXTURE_REFERENCE.accounts),
    state: clone(FIXTURE_REFERENCE.state),
    inputs: clone(FIXTURE_REFERENCE.inputs),
    expectedEffects: clone(FIXTURE_REFERENCE.expectedEffects),
    ...overrides,
  }
  for (const [key, value] of Object.entries(fixture)) {
    if (key === "state" && mode.mutableState === true) continue
    freezeValue(value)
  }
  if (mode.writable === true) return fixture
  if (mode.hidden === true) Object.defineProperty(fixture, "hidden", { value: "hidden", enumerable: false, writable: false, configurable: false })
  if (mode.symbol === true) Object.defineProperty(fixture, Symbol("hidden"), { value: "hidden", enumerable: false, writable: false, configurable: false })
  if (mode.extra === true) fixture["extra"] = "unexpected"
  if (mode.extensibleRoot === true) {
    const descriptors = Object.fromEntries(
      Object.entries(fixture).map(([key, value]) => [key, { value, enumerable: true, writable: false, configurable: false }]),
    )
    return Object.defineProperties({}, descriptors)
  }
  return Object.freeze(fixture)
}

function copyContractGraph(parent: string, name: string, instrumented: boolean): string {
  const directory = join(parent, name)
  mkdirSync(directory, { recursive: true })
  const source = require.resolve("@we-the-rebel-alliance/plugin-contract/conformance")
  copyFileSync(source, join(directory, "conformance.js"))
  cpSync(join(dirname(source), "chunks"), join(directory, "chunks"), { recursive: true })
  if (instrumented) {
    const chunkPath = join(directory, "chunks", "chunk-QVJLQOP7.js")
    const originalChunk = readFileSync(chunkPath, "utf8")
    const patchedChunk = originalChunk.replace(
      "export {\n  syntheticProviderFixture,",
      "export {\n  serializeSyntheticFixture,\n  syntheticProviderFixture,",
    )
    expect(patchedChunk, "instrumented chunk export patched").not.toBe(originalChunk)
    writeFileSync(chunkPath, patchedChunk)
    const conformancePath = join(directory, "conformance.js")
    const originalConformance = readFileSync(conformancePath, "utf8")
    const patchedConformance = originalConformance
      .replace("import {\n  isTrustedSyntheticFixture,", "import {\n  isTrustedSyntheticFixture,\n  serializeSyntheticFixture,")
      .replace("export {\n  isTrustedSyntheticFixture,", "export {\n  isTrustedSyntheticFixture,\n  serializeSyntheticFixture,")
    expect(patchedConformance, "instrumented conformance export patched").not.toBe(originalConformance)
    writeFileSync(conformancePath, patchedConformance)
  }
  return join(directory, "conformance.js")
}

interface InstrumentedConformance {
  readonly syntheticProviderFixture: typeof syntheticProviderFixture
  readonly isTrustedSyntheticFixture: (value: unknown) => boolean
  readonly serializeSyntheticFixture: (value: unknown) => {
    readonly serialized: Record<string, any>
    readonly adapters: Record<string, any>
  }
}

function assertInstrumentedFixture(fixture: SyntheticProviderFixture, instrumented: InstrumentedConformance, expected: ReturnType<typeof exposedReference>) {
  if (!instrumented.isTrustedSyntheticFixture(fixture)) throw new Error("ownership substituted: the matching module does not own the fixture")
  const bundle = instrumented.serializeSyntheticFixture(fixture)
  if (bundle.adapters.fetch !== utilitiesFixtureFetch) throw new Error("fetch callback substituted")
  if (bundle.adapters.answerAsk !== utilitiesAnswerAsk) throw new Error("answerAsk callback substituted")
  if (Object.hasOwn(bundle.adapters, "mcpCall")) throw new Error("tools substituted: mcp callback present")
  if (bundle.serialized.hasFetch !== true || bundle.serialized.hasAnswerAsk !== true) throw new Error("callbacks omitted")
  if (bundle.serialized.hasMcp !== false || bundle.serialized.hasMcpCall !== false || !Array.isArray(bundle.serialized.mcpTools) || bundle.serialized.mcpTools.length !== 0) {
    throw new Error("tools substituted: MCP declarations present")
  }
  if (Object.hasOwn(bundle.serialized, "uncertain")) throw new Error("uncertainty substituted")
  if (canonical({
    plugin: bundle.serialized.plugin,
    accounts: bundle.serialized.accounts,
    state: bundle.serialized.state,
    inputs: bundle.serialized.inputs,
    expectedEffects: bundle.serialized.expectedEffects,
  }) !== canonical(expected)) {
    throw new Error("fixture payload substituted")
  }
  return bundle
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

    const mutations: readonly { readonly label: string; readonly mutate: (spec: Record<string, any>) => void }[] = [
      { label: "state", mutate: (spec) => { spec["state"]["timers"]["fixture-existing"]["name"] = "mutated" } },
      { label: "inputs", mutate: (spec) => { spec["inputs"]["plan_timer_set"]["name"] = "mutated" } },
      { label: "expectedEffects", mutate: (spec) => { spec["expectedEffects"]["timer_set"]["target"] = "mutated" } },
      { label: "accounts", mutate: (spec) => { spec["accounts"].push({ alias: "work" }) } },
      { label: "fetch callback", mutate: (spec) => { spec["fetch"] = () => ({ status: 200 }) } },
      { label: "answerAsk callback", mutate: (spec) => { spec["answerAsk"] = () => "deny" } },
      { label: "extra spec field", mutate: (spec) => { spec["extra"] = null } },
    ]
    for (const entry of mutations) {
      expect(
        () => createFixture((spec) => {
          entry.mutate(spec as unknown as Record<string, any>)
          return syntheticProviderFixture(spec)
        }),
        `in-place spec mutation: ${entry.label}`,
      ).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
    }
    expect(FIXTURE_REFERENCE, "reference is unchanged after rejected in-place mutations").toEqual(snapshot)

    expect(fieldsOf(createFixture((() => manualFixture({ options: {}, mcpStatus: {} })) as never))).toEqual(exposedReference())
    const manualOptions = { modules: { time: true } }
    const manualStatus = { "utilities-fixture": { status: "connected" as const } }
    expect(
      fieldsOf(createFixture((() => manualFixture({ options: clone(manualOptions), mcpStatus: clone(manualStatus) })) as never, {
        options: manualOptions,
        mcpStatus: manualStatus,
      })),
    ).toEqual(exposedReference())
  })

  test("uses clean and instrumented public factory graphs, retains originating callbacks and detects substitutions at the caller boundary", async () => {
    const directory = mkdtempSync(join(tmpdir(), "utilities-236-factory-"))
    try {
      const cleanPath = copyContractGraph(directory, "clean", false)
      const instrumentedPath = copyContractGraph(directory, "instrumented", true)
      const clean = (await import(pathToFileURL(cleanPath).href)) as {
        readonly syntheticProviderFixture: typeof syntheticProviderFixture
        readonly isTrustedSyntheticFixture: (value: unknown) => boolean
      }
      const instrumented = (await import(pathToFileURL(instrumentedPath).href)) as InstrumentedConformance
      expect(clean.syntheticProviderFixture).not.toBe(syntheticProviderFixture)
      expect(instrumented.syntheticProviderFixture).not.toBe(syntheticProviderFixture)
      expect(instrumented.syntheticProviderFixture).not.toBe(clean.syntheticProviderFixture)

      const cleanFixture = createFixture(clean.syntheticProviderFixture)
      expect(cleanFixture.plugin).toBe(FIXTURE_REFERENCE.plugin)
      expect(fieldsOf(cleanFixture)).toEqual(exposedReference())
      expect(clean.isTrustedSyntheticFixture(cleanFixture), "the clean second graph trusts its own result").toBe(true)
      expect(isTrustedSyntheticFixture(cleanFixture), "the first factory module does not trust another module's result").toBe(false)

      const fixture = createFixture(instrumented.syntheticProviderFixture)
      expect(fixture.plugin).toBe(FIXTURE_REFERENCE.plugin)
      expect(fieldsOf(fixture)).toEqual(exposedReference())
      expect(instrumented.isTrustedSyntheticFixture(fixture), "the instrumented graph trusts its own result").toBe(true)
      expect(isTrustedSyntheticFixture(fixture), "the first factory module does not trust another module's result").toBe(false)
      const bundle = assertInstrumentedFixture(fixture, instrumented, exposedReference())
      expect(bundle.adapters["fetch"]).toBe(utilitiesFixtureFetch)
      expect(bundle.adapters["answerAsk"]).toBe(utilitiesAnswerAsk)
      expect(bundle.serialized).toMatchObject({
        plugin: "utilities",
        mcpTools: [],
        hasFetch: true,
        hasAnswerAsk: true,
        hasMcp: false,
        hasMcpCall: false,
      })
      expect(canonical(bundle.serialized.accounts)).toBe(canonical(exposedReference().accounts))
      expect(canonical(bundle.serialized.state)).toBe(canonical(exposedReference().state))
      expect(canonical(bundle.serialized.inputs)).toBe(canonical(exposedReference().inputs))
      expect(canonical(bundle.serialized.expectedEffects)).toBe(canonical(exposedReference().expectedEffects))
      const state = clone(FIXTURE_REFERENCE.state) as Record<string, unknown>
      const effects: SyntheticEffectInput[] = []
      const context = contextFor(state, effects)
      expect(await bundle.adapters["fetch"](requestOf(), context)).toEqual({
        status: 200,
        headers: { "content-type": "application/json" },
        body: JSON.stringify(SYNTHETIC_NATIVE_MANIFEST),
      })
      expect(bundle.adapters["answerAsk"]({ action: "utilities.timer_set", resources: ["default:time.timers.write"], probe: "refusal" })).toBe("deny")
      expect(bundle.adapters["answerAsk"]({ action: "utilities.timer_set", resources: ["default:time.timers.write"], probe: "approval" })).toBe("approve")
      expect(state).toEqual(clone(FIXTURE_REFERENCE.state))
      expect(effects).toEqual([])

      const originalKeys = ["accounts", "answerAsk", "expectedEffects", "fetch", "inputs", "plugin", "state"]
      const substitutionCases: readonly {
        readonly label: string
        readonly makeSpec: (spec: SyntheticProviderFixtureSpec & Record<string, unknown>) => Record<string, unknown>
        readonly pattern: RegExp
      }[] = [
        {
          label: "fetch callback",
          makeSpec: (spec) => ({ ...spec, fetch: () => ({ status: 200, body: "substituted" }) }),
          pattern: /fetch callback substituted/u,
        },
        {
          label: "answerAsk callback",
          makeSpec: (spec) => ({ ...spec, answerAsk: () => "deny" }),
          pattern: /answerAsk callback substituted/u,
        },
        {
          label: "tools",
          makeSpec: (spec) => ({ ...spec, mcp: { tools: [{ name: "foreign_tool", mutating: true }], call: async () => ({ ok: true }) } }),
          pattern: /tools substituted/u,
        },
      ]
      for (const entry of substitutionCases) {
        let passedSpec: (SyntheticProviderFixtureSpec & Record<string, unknown>) | undefined
        const substituted = createFixture((spec) => {
          passedSpec = spec as SyntheticProviderFixtureSpec & Record<string, unknown>
          expect(spec.fetch).toBe(utilitiesFixtureFetch)
          expect(spec.answerAsk).toBe(utilitiesAnswerAsk)
          return instrumented.syntheticProviderFixture(entry.makeSpec(passedSpec) as unknown as SyntheticProviderFixtureSpec)
        })
        expect(fieldsOf(substituted), `${entry.label} keeps public reference`).toEqual(exposedReference())
        expect(instrumented.isTrustedSyntheticFixture(substituted), `${entry.label} is trusted by its factory`).toBe(true)
        expect(() => assertInstrumentedFixture(substituted, instrumented, exposedReference()), entry.label).toThrow(entry.pattern)
        expect(passedSpec?.fetch, `${entry.label} original spec fetch stays intact`).toBe(utilitiesFixtureFetch)
        expect(passedSpec?.answerAsk, `${entry.label} original spec answerAsk stays intact`).toBe(utilitiesAnswerAsk)
        expect(Object.keys(passedSpec ?? {}).sort(), `${entry.label} original spec keys stay intact`).toEqual(originalKeys)
        expect(canonical(passedSpec?.state), `${entry.label} original spec state stays intact`).toBe(canonical(FIXTURE_REFERENCE.state))
      }

      let uncertaintySpec: (SyntheticProviderFixtureSpec & Record<string, unknown>) | undefined
      expect(() => createFixture((spec) => {
        uncertaintySpec = spec as SyntheticProviderFixtureSpec & Record<string, unknown>
        expect(spec.fetch).toBe(utilitiesFixtureFetch)
        expect(spec.answerAsk).toBe(utilitiesAnswerAsk)
        return instrumented.syntheticProviderFixture({ ...uncertaintySpec, uncertain: { method: "timer_set" } } as SyntheticProviderFixtureSpec)
      }), "uncertainty substitution fails the combined public check").toThrow(/unexpected own field uncertain/u)
      expect(uncertaintySpec?.fetch).toBe(utilitiesFixtureFetch)
      expect(uncertaintySpec?.answerAsk).toBe(utilitiesAnswerAsk)
      expect(Object.keys(uncertaintySpec ?? {}).sort()).toEqual(originalKeys)
      expect(canonical(uncertaintySpec?.state)).toBe(canonical(FIXTURE_REFERENCE.state))

      let ownershipSpec: (SyntheticProviderFixtureSpec & Record<string, unknown>) | undefined
      const foreignOwned = createFixture((spec) => {
        ownershipSpec = spec as SyntheticProviderFixtureSpec & Record<string, unknown>
        return clean.syntheticProviderFixture(spec)
      })
      expect(fieldsOf(foreignOwned), "ownership substitution keeps public reference").toEqual(exposedReference())
      expect(clean.isTrustedSyntheticFixture(foreignOwned)).toBe(true)
      expect(instrumented.isTrustedSyntheticFixture(foreignOwned)).toBe(false)
      expect(() => assertInstrumentedFixture(foreignOwned, instrumented, exposedReference()), "ownership substitution").toThrow(/ownership substituted/u)
      expect(ownershipSpec?.fetch).toBe(utilitiesFixtureFetch)
      expect(ownershipSpec?.answerAsk).toBe(utilitiesAnswerAsk)
    } finally {
      rmSync(directory, { recursive: true, force: true })
    }

    const baseline = exposedReference()
    const fakeTrusted = createFixture((() => manualFixture() as never) as never)
    expect(isTrustedSyntheticFixture(fakeTrusted)).toBe(false)
    const stateWithUndefined = clone(FIXTURE_REFERENCE.state) as Json
    stateWithUndefined["timers"]["fixture-existing"]["extra"] = undefined
    const inputsWithUndefined = clone(FIXTURE_REFERENCE.inputs) as Json
    inputsWithUndefined["plan_timer_set"]["extra"] = undefined
    const wrongManual: readonly { readonly label: string; readonly fixture: unknown; readonly controls?: unknown }[] = [
      { label: "null accounts", fixture: manualFixture({ accounts: null }) },
      { label: "wrong plugin", fixture: manualFixture({ plugin: "other" }) },
      { label: "widened accounts", fixture: manualFixture({ accounts: [{ alias: "work" }] }) },
      { label: "changed state", fixture: manualFixture({ state: { timers: {} } }) },
      { label: "changed inputs", fixture: manualFixture({ inputs: { ...baseline.inputs, plan_timer_set: { name: "other" } } }) },
      {
        label: "changed expected effects",
        fixture: manualFixture({
          expectedEffects: {
            ...baseline.expectedEffects,
            timer_set: { ...(baseline.expectedEffects["timer_set"] as Json), account: "other" },
          },
        }),
      },
      { label: "nested undefined state field", fixture: manualFixture({ state: stateWithUndefined }) },
      { label: "nested undefined input field", fixture: manualFixture({ inputs: inputsWithUndefined }) },
      { label: "extensible fixture root", fixture: manualFixture({}, { extensibleRoot: true }) },
      { label: "extra public field", fixture: manualFixture({}, { extra: true }) },
      { label: "hidden non-enumerable field", fixture: manualFixture({}, { hidden: true }) },
      { label: "hidden symbol field", fixture: manualFixture({}, { symbol: true }) },
      { label: "writable own descriptor", fixture: manualFixture({}, { writable: true }) },
      { label: "mutable nested state", fixture: manualFixture({}, { mutableState: true }) },
      { label: "unexpected uncertainty field", fixture: manualFixture({ uncertain: { method: "timer_set" } }) },
      { label: "wrong default options", fixture: manualFixture({ options: { extra: true }, mcpStatus: {} }) },
      { label: "wrong default mcpStatus", fixture: manualFixture({ options: {}, mcpStatus: { server: { status: "connected" } } }) },
      { label: "options changed from controls", fixture: manualFixture({ options: { modules: { time: false } }, mcpStatus: {} }), controls: { options: { modules: { time: true } }, mcpStatus: {} } },
      { label: "mcpStatus changed from controls", fixture: manualFixture({ options: {}, mcpStatus: { server: { status: "disabled" } } }), controls: { options: {}, mcpStatus: { server: { status: "connected" } } } },
      { label: "missing kind", fixture: { ...baseline } },
    ]
    for (const entry of wrongManual) {
      expect(
        () => createFixture((() => entry.fixture) as never, entry.controls as never),
        entry.label,
      ).toThrow(/SYNTHETIC_FIXTURE_INVALID/)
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
