import { describe, expect, test } from "vitest"
import * as z from "zod"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { acceptAnswer } from "@we-the-rebel-alliance/plugin-contract/read"
import type { SourceItem } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { WEATHER_ATTRIBUTION } from "../../src/domain/contract.js"
import { createHandlers } from "../../src/handlers/index.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import { weatherBase } from "../fixtures.js"

const call = () => ({ account: "default", signal: new AbortController().signal } as unknown as MethodCall)

const timer = (name: string, overdue = false) => ({
  name, deadline_utc: "2027-01-01T00:00:00Z", original_deadline: "2027-01-01T00:00:00Z", timezone: "UTC",
  description: "Release review", tags: ["release"], created_at_utc: "2026-12-06T12:00:00Z",
  updated_at_utc: "2026-12-06T12:00:00Z", status: overdue ? "overdue" : "pending", overdue,
  remaining_seconds: overdue ? -60 : 3600, remaining: overdue ? "-1m" : "1h",
})

const session = {
  id: "ses_recent", title: "Release notes", project: "proj_1", agent: "build", model: "openai/gpt-5",
  outcome: "succeeded" as const, cost: 0.0123,
  tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } },
  created: 1_790_000_000_000, updated: 1_790_000_100_000, directory: "/project",
}

function handlers(provider: Partial<Provider>): ReturnType<typeof createHandlers> {
  const base: Provider = {
    invoke: async () => { throw new Error("not used") },
    runtimeStatus: async () => { throw new Error("not used") },
    weatherStatus: async () => ({ tier: "free", key: "none", attribution: WEATHER_ATTRIBUTION }),
    settleWeather: async () => {},
    sessions: async () => ({ window: { from: null, to: null }, totals: { sessions: 1, subagents: 0, cost: 0.0123, unknownCost: 0, unknownTokens: 0, tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } } }, rows: [session], more: false, trust: "untrusted" }),
    grep: async () => { throw new Error("not used") },
    installNatives: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
    installSpeech: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
    close: async () => {},
    ...provider,
  }
  return createHandlers({ provider: base, manifest, version, hostVersion: "2.6.7", access: "all" })
}

const source = (id: string) => manifest.sources.find(entry => entry.id === id) as Extract<SourceItem, { kind: "snapshot" }>

const weather = {
  ...weatherBase,
  current: {
    time: "2026-10-29T12:00", interval: 900, temperature_2m: 21, relative_humidity_2m: 50,
    apparent_temperature: 20, precipitation: 0, rain: 0, showers: 0, snowfall: 0,
    weather_code: 1, cloud_cover: 10, wind_speed_10m: 12, wind_gusts_10m: 20,
  },
  units: { temperature_2m: "°C", apparent_temperature: "°C", relative_humidity_2m: "%", precipitation: "mm", rain: "mm", cloud_cover: "%", wind_speed_10m: "km/h", wind_gusts_10m: "km/h", weather_code: "WMO code" },
  attribution: WEATHER_ATTRIBUTION,
}

describe("snapshot source reads", () => {
  test("utilities.timers reads an analytical table of the project timers and validates against the source output", async () => {
    const offsets: unknown[] = []
    const table = handlers({
      invoke: async (tool, input) => {
        offsets.push({ tool, input })
        return { total: 2, count: 2, nextOffset: null, timers: [timer("release"), timer("overdue", true)] }
      },
    })
    const answer = await table["timers_snapshot"]!.run({}, call()) as { asOf: string; data: { columns: { key: string }[]; rows: Record<string, unknown>[]; truncated: boolean }; trust: string }
    expect(offsets).toEqual([{ tool: "timer_list", input: { offset: 0, limit: 100 } }])
    expect(Number.isFinite(Date.parse(answer.asOf))).toBe(true)
    expect(answer.trust).toBe("untrusted")
    expect(answer.data.columns.map(column => column.key)).toContain("deadline_utc")
    expect(answer.data.rows).toHaveLength(2)
    expect(answer.data.rows[1]).toMatchObject({ name: "overdue", overdue: true, tags: "release", remaining: "-1m" })
    expect(answer.data.truncated).toBe(false)
    const accepted = acceptAnswer(source("utilities.timers"), "default", answer)
    expect(accepted.ok, accepted.ok ? "" : accepted.failure.message).toBe(true)
  })

  test("utilities.timers pages the store and marks truncation only when a page remains", async () => {
    let calls = 0
    const paged = handlers({
      invoke: async (_tool, input) => {
        calls += 1
        const offset = (input as { offset: number }).offset
        return offset === 0
          ? { total: 2, count: 1, nextOffset: 1, timers: [timer("one")] }
          : { total: 2, count: 1, nextOffset: null, timers: [timer("two")] }
      },
    })
    const complete = await paged["timers_snapshot"]!.run({}, call()) as { data: { rows: unknown[]; truncated: boolean } }
    expect(calls).toBe(2)
    expect(complete.data.rows).toHaveLength(2)
    expect(complete.data.truncated).toBe(false)
  })

  test("utilities.sessions reads a table of the project sessions and validates against the source output", async () => {
    let seen: unknown
    const table = handlers({ sessions: async (input) => { seen = input; return {
      window: { from: null, to: null },
      totals: { sessions: 1, subagents: 0, cost: 0.0123, unknownCost: 0, unknownTokens: 0, tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } } },
      rows: [session], more: true, trust: "untrusted",
    } } })
    const answer = await table["sessions_snapshot"]!.run({}, call()) as { asOf: string; data: { rows: Record<string, unknown>[]; truncated: boolean; notice?: string }; trust: string }
    expect(seen).toEqual({ limit: 100 })
    expect(answer.data.rows[0]).toMatchObject({ id: "ses_recent", cost: 0.0123, tokens_input: 100, tokens_cache_write: 2, outcome: "succeeded" })
    expect(answer.data.rows[0]?.["tokens"]).toBeUndefined()
    expect(answer.data.truncated).toBe(true)
    expect(answer.data.notice).toContain("totals cover the whole window")
    const accepted = acceptAnswer(source("utilities.sessions"), "default", answer)
    expect(accepted.ok, accepted.ok ? "" : accepted.failure.message).toBe(true)
  })

  test("utilities.weather reads a record of current weather with attribution and validates against the source output", async () => {
    const calls: unknown[] = []
    const table = handlers({ invoke: async (tool, input) => { calls.push({ tool, input }); return weather } })
    const answer = await table["weather_snapshot"]!.run({ location: "Cape Town" }, call()) as { asOf: string; data: { title: string; fields: { label: string; value: string }[] }; trust: string }
    expect(calls).toEqual([{ tool: "weather_current", input: { location: "Cape Town" } }])
    expect(answer.asOf).toBe(weatherBase.fetched_at)
    expect(answer.data.title).toBe("Weather in Synthetic")
    expect(answer.data.fields.find(field => field.label === "Temperature")?.value).toBe("21 °C")
    expect(answer.data.fields.find(field => field.label === "Attribution")?.value).toBe(WEATHER_ATTRIBUTION)
    expect(answer.data.fields.find(field => field.label === "Place")?.value).toBe("Synthetic")
    expect(answer.data.fields.length).toBeLessThanOrEqual(24)
    const accepted = acceptAnswer(source("utilities.weather"), "default", answer)
    expect(accepted.ok, accepted.ok ? "" : accepted.failure.message).toBe(true)
  })

  test("a weather snapshot accepts only the selected place and keeps scope out of the provider input", async () => {
    const calls: unknown[] = []
    const table = handlers({ invoke: async (_, input) => { calls.push(input); return weather } })
    const method = table["weather_snapshot"]!
    const scoped = { location: "Cape Town", scope: { location: "Cape Town" } }
    const schema = z.fromJSONSchema(method.input as never)
    expect(schema.safeParse(scoped).success).toBe(true)
    await method.run(scoped, call())
    await expect(method.run({ ...scoped, location: "London" }, call())).rejects.toMatchObject({ refusal: { code: "PERMISSION_DENIED" } })
    for (const scope of [{}, { location: ["Cape Town"] }, { location: "Cape Town", other: true }]) {
      expect(schema.safeParse({ ...scoped, scope }).success).toBe(false)
    }
    expect(calls).toEqual([{ location: "Cape Town" }])
  })

  test("every snapshot handler publishes an output schema the register can read", () => {
    const h = handlers({})
    for (const method of ["timers_snapshot", "sessions_snapshot", "weather_snapshot"]) {
      expect(() => z.fromJSONSchema(h[method]!.output as never), method).not.toThrow()
      expect(() => z.fromJSONSchema(h[method]!.input as never), method).not.toThrow()
    }
  })
})
