// Weather key boundary: the free tier uses the public hosts with no key; a connected Open-Meteo commercial key is passed
// in OPEN_METEO_API_KEY to the customer hosts, and 401/403 maps to WEATHER_KEY_REJECTED without echoing the key.
import { afterEach, describe, expect, test } from "vitest"
import { RegisterError, type MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { WEATHER_ATTRIBUTION } from "../../src/domain/contract.js"
import { createHandlers } from "../../src/handlers/index.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import { createRuntime } from "../../src/provider/runtime.js"
import { createWeatherKey } from "../../src/provider/weather.js"
import { fixture, signal, type Fixture } from "../fixtures.js"

const cleanups: Array<() => Promise<unknown>> = []
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close()
})

function integrationDouble() {
  let connection: Record<string, unknown> | undefined
  let credential: unknown
  const statusCalls: unknown[] = []
  const integration = {
    connection: {
      active: async () => connection,
      resolve: async () => credential,
      status: async (input: unknown) => { statusCalls.push(input) },
    },
  }
  return {
    weather: createWeatherKey(integration as never),
    connect(value: Record<string, unknown>) { connection = value },
    free() { connection = undefined; credential = undefined },
    credential(value: unknown) { credential = value },
    statusCalls,
  }
}

const credentialConnection = { type: "credential", id: "credential-1", label: "Open-Meteo", method: "key" }

function provider(runtime: Awaited<ReturnType<typeof createRuntime>>, weather: ReturnType<typeof createWeatherKey>): Provider {
  return {
    invoke: (tool, input, work) => runtime.invoke(tool, input, work),
    runtimeStatus: work => runtime.status(work),
    weatherStatus: () => weather.status(),
    settleWeather: rejected => weather.settle(rejected),
    sessions: async () => { throw new Error("not used") },
    grep: async () => { throw new Error("not used") },
    installNatives: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
    installSpeech: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
    close: () => runtime.close(),
  }
}

async function production(f: Fixture, weather: ReturnType<typeof createWeatherKey>) {
  const runtime = await createRuntime(f.options({ weatherKey: () => weather.key() }))
  cleanups.push(() => runtime.close())
  return createHandlers({ provider: provider(runtime, weather), manifest, version, hostVersion: "2.6.7", access: "all" })
}

const call = () => ({ signal: signal() }) as MethodCall

const WEATHER_INPUTS: Record<string, Readonly<Record<string, unknown>>> = {
  weather_geocode: { query: "Cape Town" },
  weather_current: { location: "Cape Town" },
  weather_daily: { location: "Cape Town" },
  weather_hourly: { location: "Cape Town" },
  weather_demand_signal: { location: "Cape Town" },
  weather_summary: { location: "Cape Town" },
}

describe("Open-Meteo weather key routing", () => {
  test("resolves free, connected and rejected states", async () => {
    const d = integrationDouble()
    d.free()
    expect(await d.weather.key()).toBeUndefined()
    expect(await d.weather.status()).toMatchObject({ tier: "free", key: "none", attribution: WEATHER_ATTRIBUTION })
    expect((await d.weather.status()).next).toContain("non-commercial")

    d.connect(credentialConnection)
    d.credential({ type: "key", key: "secret-commercial-key" })
    expect(await d.weather.key()).toBe("secret-commercial-key")
    expect(await d.weather.status()).toEqual({ tier: "commercial", key: "connected", attribution: WEATHER_ATTRIBUTION })

    d.credential({ type: "oauth" })
    expect(await d.weather.key()).toBeUndefined()

    d.connect({ ...credentialConnection, status: { status: "needs_auth", message: "rejected" } })
    d.credential({ type: "key", key: "secret-commercial-key" })
    expect(await d.weather.status()).toMatchObject({ tier: "commercial", key: "rejected" })
    await d.weather.key()
    await d.weather.settle(true)
    expect(d.statusCalls.at(-1)).toMatchObject({
      integrationID: "open-meteo",
      status: { status: "needs_auth", message: expect.stringMatching(/rejected/i) },
    })
    await d.weather.settle(false)
    expect(d.statusCalls.at(-1)).toMatchObject({ status: undefined })
  })

  test("free-tier weather works through the production handler on the exact public endpoint", async () => {
    const f = await fixture(); cleanups.push(f.cleanup)
    const d = integrationDouble()
    d.free()
    const handlers = await production(f, d.weather)
    const answer = await handlers["weather_current"]!.run({ location: "Cape Town" }, call())
    expect(answer).toMatchObject({ source: "open-meteo", attribution: WEATHER_ATTRIBUTION })
    const calls = await f.recorded()
    expect(calls).toHaveLength(1)
    expect(calls[0]!.program).toBe("weather-signal")
    expect(calls[0]!.argv).toEqual(expect.arrayContaining([
      "--forecast-base-url=https://api.open-meteo.com/v1/forecast",
      "--geocode-base-url=https://geocoding-api.open-meteo.com/v1/search",
      "--historical-base-url=https://archive-api.open-meteo.com/v1/archive",
    ]))
    expect(calls[0]!.argv.join(" ")).not.toContain("customer-")
    expect(calls[0]!.env.OPEN_METEO_API_KEY).toBeUndefined()
  })

  test("every weather handler uses the customer hosts and OPEN_METEO_API_KEY when a key is connected", async () => {
    const f = await fixture(); cleanups.push(f.cleanup)
    const d = integrationDouble()
    d.connect(credentialConnection)
    d.credential({ type: "key", key: "secret-commercial-key" })
    const handlers = await production(f, d.weather)
    for (const [method, input] of Object.entries(WEATHER_INPUTS)) {
      const answer = await handlers[method]!.run(input, call())
      expect(answer, method).toMatchObject({ attribution: WEATHER_ATTRIBUTION })
    }
    const calls = await f.recorded()
    expect(calls).toHaveLength(Object.keys(WEATHER_INPUTS).length)
    for (const entry of calls) {
      expect(entry.argv).toEqual(expect.arrayContaining([
        "--forecast-base-url=https://customer-api.open-meteo.com/v1/forecast",
        "--geocode-base-url=https://customer-geocoding-api.open-meteo.com/v1/search",
        "--historical-base-url=https://customer-archive-api.open-meteo.com/v1/archive",
      ]))
      expect(entry.argv.join(" ")).not.toContain("secret-commercial-key")
      expect(entry.env.OPEN_METEO_API_KEY).toBe("secret-commercial-key")
    }
  })

  test("a rejected commercial key marks needs_auth and never echoes the key", async () => {
    const body = `record({}); process.stderr.write(JSON.stringify({ causes: ['API returned status 401 Unauthorized'], error: 'weather request failed' })); process.exitCode = 1`
    const f = await fixture({ body }); cleanups.push(f.cleanup)
    const d = integrationDouble()
    d.connect(credentialConnection)
    d.credential({ type: "key", key: "secret-commercial-key" })
    const handlers = await production(f, d.weather)
    const error = await handlers["weather_current"]!.run({ location: "Cape Town" }, call()).catch((cause: unknown) => cause)
    expect(error).toBeInstanceOf(RegisterError)
    const refusal = (error as RegisterError).refusal
    expect(refusal.what).toContain("WEATHER_KEY_REJECTED")
    expect(refusal.what).not.toContain("secret-commercial-key")
    expect(refusal.next).not.toContain("secret-commercial-key")
    expect(d.statusCalls.at(-1)).toMatchObject({ status: { status: "needs_auth" } })
  })
})
