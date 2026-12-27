// Every declared route once with a valid input and once refused, against synthetic offline time/weather programs, a
// synthetic speech bridge and private session doubles. Nothing contacts a provider, a real host, a microphone or a
// session database; all state lives in a disposable fixture root.
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { afterEach, describe, expect, test, vi } from "vitest"
import * as z from "zod"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { TOOLS } from "../../src/domain/contract.js"
import { createHandlers } from "../../src/handlers/index.js"
import { outputJson } from "../../src/handlers/schema.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import { speechOutputs } from "../../src/provider/modules/speech/contracts.js"
import { timeOutputs } from "../../src/provider/modules/time/contracts.js"
import { createRuntime } from "../../src/provider/runtime.js"
import { fixture, signal, wav } from "../fixtures.js"

const cleanups: Array<() => Promise<unknown>> = []
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const close of cleanups.splice(0).reverse()) await close()
})

const SESSIONS = {
  window: { from: null, to: null },
  totals: { sessions: 0, subagents: 0, cost: 0, unknownCost: 0, unknownTokens: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } },
  rows: [], more: false, trust: "untrusted" as const,
}
const GREP = {
  query: "needle", window: { from: null, to: null }, scanned: 1,
  rows: [{ session: "ses_synthetic", message: "msg_synthetic", field: "message.text", snippet: "needle" }],
  more: false, truncated: false, trust: "untrusted" as const,
}
const WEATHER_STATUS = { tier: "free", key: "none", attribution: "Weather data by Open-Meteo.com (CC BY 4.0)" } as const

async function setup() {
  const f = await fixture(); cleanups.push(f.cleanup)
  const runtime = await createRuntime(f.options()); cleanups.push(() => runtime.close())
  const provider: Provider = {
    invoke: (tool, input, work) => runtime.invoke(tool, input, work),
    runtimeStatus: work => runtime.status(work),
    weatherStatus: async () => WEATHER_STATUS,
    settleWeather: async () => undefined,
    sessions: async () => SESSIONS,
    grep: async () => GREP,
    installNatives: work => runtime.installNatives({ signal: work }),
    installSpeech: work => runtime.installSpeech({ signal: work }),
    close: () => runtime.close(),
  }
  const handlers = createHandlers({ provider, manifest, version, hostVersion: "2.6.7", access: "all" })
  const emitted: string[] = []
  const call = (plan?: unknown): MethodCall => ({
    sessionID: "session-synthetic", agent: "build", messageID: "message-synthetic", id: "call-synthetic", door: "tool",
    progress: async () => undefined, account: "default", signal: signal(), ...(plan === undefined ? {} : { plan }),
    unguardedAgents: async () => ({ ok: true as const, agents: [] }),
    bus: { name: "utilities", emit: async (event: string) => { emitted.push(event); return { ok: true as const, event } } },
  }) as unknown as MethodCall
  return { f, runtime, handlers, emitted, call }
}

const MODULE_INPUTS: Record<string, Readonly<Record<string, unknown>>> = {
  time_now: { timezones: ["UTC"], format: "rfc3339" },
  time_zones: { region: "Europe" },
  time_zone_info: { timezone: "Europe/London" },
  time_convert: { datetime: "2026-10-29T12:00:00Z", from_timezone: "UTC", to_timezone: "Europe/London" },
  time_calendar: { date: "2026-10-29" },
  time_add: { date: "2026-10-29", operation: "add", amount: 1, unit: "days" },
  time_between: { from: "2026-10-29", to: "2026-10-30" },
  time_format: { input: "2026-10-29T12:00:00Z", output_format: "rfc3339" },
  time_holidays: { mode: "check", date: "2026-10-29", country: "GB" },
  time_business_days: { mode: "between", from: "2026-10-29", to: "2026-10-30" },
  timer_set: { name: "runtime-timer-2", deadline: "2027-01-01T00:00:00Z" },
  timer_get: { name: "runtime-timer" },
  timer_list: {},
  timer_check: {},
  timer_delete: { name: "runtime-timer" },
  weather_geocode: { query: "Cape Town" },
  weather_current: { location: "Cape Town" },
  weather_daily: { location: "Cape Town" },
  weather_hourly: { location: "Cape Town" },
  weather_demand_signal: { location: "Cape Town" },
  weather_summary: { location: "Cape Town" },
  speech_transcribe: { path: "clip.wav" },
  speech_synthesize: { text: "hello" },
}

describe("every declared route with synthetic doubles", () => {
  test("all 34 methods answer valid output; previews are effect-free and commits write only local state", async () => {
    const { f, runtime, handlers, emitted, call } = await setup()
    const { writeFileSync } = await import("node:fs")
    writeFileSync(join(f.project, "clip.wav"), wav())
    await runtime.invoke("timer_set", { name: "runtime-timer", deadline: "2027-01-01T00:00:00Z" }, signal())

    // The 20 plain tool handlers answer valid output for their published output schema.
    const plainTools = Object.keys(TOOLS).filter(tool => !["timer_set", "timer_delete", "speech_synthesize"].includes(tool))
    expect(plainTools).toHaveLength(20)
    for (const tool of plainTools) {
      const answer = await handlers[tool]!.run(MODULE_INPUTS[tool], call())
      expect(z.fromJSONSchema(handlers[tool]!.output as never).safeParse(answer).success, tool).toBe(true)
    }
    for (const [method, input] of [["status", {}], ["diagnose", {}], ["sessions", {}], ["sessions_grep", { text: "needle" }]] as const) {
      const answer = await handlers[method]!.run(input, call())
      expect(z.fromJSONSchema(handlers[method]!.output as never).safeParse(answer).success, method).toBe(true)
    }

    // Every runtime-backed route answers directly from the synthetic program too.
    const runtimeSchemas: Record<string, unknown> = {
      timer_set: outputJson(timeOutputs.timer_set),
      timer_delete: outputJson(timeOutputs.timer_delete),
      speech_synthesize: outputJson(speechOutputs.synthesize),
    }
    for (const tool of Object.keys(TOOLS)) {
      const answer = await runtime.invoke(tool as keyof typeof TOOLS, MODULE_INPUTS[tool], signal())
      const schema = runtimeSchemas[tool] ?? handlers[tool]!.output
      expect(z.fromJSONSchema(schema as never).safeParse(answer).success, `runtime ${tool}`).toBe(true)
    }

    // All five previews write nothing and emit nothing; each commit writes once from its stored preview.
    const emittedBefore = emitted.length
    const plans: Record<string, { input: Readonly<Record<string, unknown>>; commit: string }> = {
      plan_timer_set: { input: { name: "route-timer", deadline: "2027-01-01T00:00:00Z" }, commit: "timer_set" },
      plan_timer_delete: { input: { name: "route-timer" }, commit: "timer_delete" },
      plan_speech_synthesize: { input: { text: "hello", path: "route.wav" }, commit: "speech_synthesize" },
      plan_native_install: { input: {}, commit: "native_install" },
      plan_speech_install: { input: {}, commit: "speech_install" },
    }
    const previews: Array<[string, string, Readonly<Record<string, unknown>>, unknown]> = []
    for (const [planMethod, { input, commit }] of Object.entries(plans)) {
      const preview = await handlers[planMethod]!.run(input, call()) as { method: string; output: unknown }
      expect(preview.method, planMethod).toBe(commit)
      expect(preview, planMethod).not.toHaveProperty("planId")
      const planParsed = z.fromJSONSchema(handlers[planMethod]!.output as never).safeParse(preview.output)
      expect(planParsed.success, `${planMethod}: ${planParsed.success ? "" : JSON.stringify(planParsed.error.issues)}`).toBe(true)
      previews.push([planMethod, commit, input, preview])
    }
    expect(existsSync(join(f.project, "route.wav"))).toBe(false)
    expect(emitted.length).toBe(emittedBefore)
    for (const [, commit, , preview] of previews) {
      const answer = await handlers[commit]!.run({}, call(preview)) as { output: Record<string, unknown>; trust: string }
      expect(answer.trust, commit).toBe("untrusted")
      expect(z.fromJSONSchema(handlers[commit]!.output as never).safeParse(answer).success, commit).toBe(true)
      if (commit === "speech_synthesize") {
        expect(answer.output["path"]).toBe(join(f.project, "route.wav"))
        expect(existsSync(join(f.project, "route.wav"))).toBe(true)
        expect(statSync(join(f.project, "route.wav")).size).toBeGreaterThan(44)
      }
      if (commit === "native_install" || commit === "speech_install") {
        expect(answer.output, commit).toMatchObject({ downloaded: [], bytes: 0, cacheDirectory: f.cache })
      }
    }
    expect(emitted.length - emittedBefore).toBe(5)
    expect(new Set(emitted)).toEqual(new Set(["changed"]))
    expect(f.state.startsWith(f.root)).toBe(true)
  })

  test("every handler input schema refuses an unexpected field; runtime refuses invalid input before any program", async () => {
    const { f, runtime, handlers } = await setup()
    for (const [method, handler] of Object.entries(handlers)) {
      expect(z.fromJSONSchema(handler.input as never).safeParse({ unexpected: true }).success, method).toBe(false)
    }
    await runtime.invoke("time_calendar", { date: "2026-10-29" }, signal())
    const before = readFileSync(f.calls, "utf8")
    for (const tool of Object.keys(TOOLS)) {
      const error = await runtime.invoke(tool as keyof typeof TOOLS, { unexpected: true }, signal()).catch(cause => cause) as { code?: unknown }
      expect(error.code, tool).toBe("INPUT_INVALID")
    }
    expect(readFileSync(f.calls, "utf8")).toBe(before)
  })

  test("the synthetic child sees scoped local inputs and never a session, timer or secret marker", async () => {
    const { f, handlers, call } = await setup()
    vi.stubEnv("SYNTHETIC_PRIVATE_MARKER", "private-session-value")
    await handlers["time_now"]!.run({ timezones: ["UTC"] }, call())
    await handlers["weather_current"]!.run({ location: "Cape Town", country: "ZA" }, call())
    const calls = await f.recorded() as { program: string; argv: string[]; env: Record<string, string> }[]
    const weather = calls.find(entry => entry.program === "weather-signal")!
    expect(weather.argv.join(" ")).toContain("Cape Town")
    expect(weather.argv.join(" ")).not.toContain("private-session-value")
    expect(weather.env["SYNTHETIC_PRIVATE_MARKER"]).toBeUndefined()
    expect(weather.env["PATH"]).toBe("")
    expect(calls.every(entry => entry.env["SYNTHETIC_PRIVATE_MARKER"] === undefined)).toBe(true)
  })
})
