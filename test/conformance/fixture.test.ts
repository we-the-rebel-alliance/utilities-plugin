import { generateKeyPairSync } from "node:crypto"
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { signGrant, verifyGrant, type GrantRequest } from "@we-the-rebel-alliance/plugin-contract/grant"
import { manifestHash } from "@we-the-rebel-alliance/plugin-contract/manifest"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { createHandlers } from "../../src/handlers/index.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import { WEATHER_ATTRIBUTION } from "../../src/domain/contract.js"
import { calendar, weatherBase } from "../fixtures.js"

/**
 * The conformance evidence: `fixtures/conformance.json`, recorded from the plugin's own handlers. It holds the status
 * answer, the one bus event a write emits, the namespace text, a valid input for each planning read (which T1 uses to
 * reach the permission gate of its commit), the non-local `utilities.timer.delete` preview and commit, and the five
 * grant cases #40 names signed with a fresh ephemeral key (only the public key is recorded). Regenerate it with
 * `UPDATE_FIXTURES=1 npx vitest run test/conformance/fixture.test.ts`; the test fails when it drifts.
 */
const file = fileURLToPath(new URL("../../fixtures/conformance.json", import.meta.url))
const PLUGIN = "@we-the-rebel-alliance/utilities-plugin"
const DELETE_ACTION = "utilities.timer.delete"
const DELETE_CAPABILITY = "timer_delete"
const GRANT_NOW = 1_800_000_000

/** The inputs T1 needs to reach the permission gate of each commit, through its planning read. The recorder redacts
 * the timer name as personal data, so the fixture carries its placeholder and this test uses the same value. */
const RPC_INPUTS = {
  plan_timer_set: { name: "<redacted:personal>", deadline: "2027-01-01T00:00:00Z" },
  plan_timer_delete: { name: "<redacted:personal>" },
  plan_speech_synthesize: { text: "hello" },
  plan_native_install: {},
  plan_speech_install: {},
}

const NOW = Date.parse("2026-12-06T12:00:00Z")
const timerRecord = {
  name: RPC_INPUTS.plan_timer_delete.name, deadline_utc: "2027-01-01T00:00:00Z", original_deadline: "2027-01-01T00:00:00Z",
  timezone: "UTC", tags: [], created_at_utc: "2026-12-06T12:00:00Z", updated_at_utc: "2026-12-06T12:00:00Z",
  status: "pending", overdue: false, remaining_seconds: 1, remaining: "1s",
}
const weatherCurrent = {
  ...weatherBase,
  current: {
    time: "2026-10-29T12:00", interval: 900, temperature_2m: 21, relative_humidity_2m: 50,
    apparent_temperature: 20, precipitation: 0, rain: 0, showers: 0, snowfall: 0,
    weather_code: 1, cloud_cover: 10, wind_speed_10m: 12, wind_gusts_10m: 20,
  },
  units: { temperature_2m: "°C", apparent_temperature: "°C", relative_humidity_2m: "%", precipitation: "mm", rain: "mm", cloud_cover: "%", wind_speed_10m: "km/h", wind_gusts_10m: "km/h", weather_code: "WMO code" },
  attribution: WEATHER_ATTRIBUTION,
}

/** The provider's answers, as the recorded status, source and write reads see them. */
const provider: Provider = {
  invoke: async (tool) =>
    tool === "timer_delete" ? { name: RPC_INPUTS.plan_timer_delete.name, deleted: true, deleted_tags: 0 }
      : tool === "timer_list" ? { total: 1, count: 1, nextOffset: null, timers: [timerRecord] }
      : tool === "weather_current" ? weatherCurrent
      : calendar,
  runtimeStatus: async () => ({
    platform: { target: "linux-x64-gnu", availability: "AVAILABLE" },
    modules: { time: { availability: "AVAILABLE" }, weather: { availability: "AVAILABLE" }, speech: { availability: "AVAILABLE" } },
    speech: {
      assets: [
        { role: "engine", name: "utilities-speech-linux-x64-gnu", bytes: 1, state: "missing" },
        { role: "tiny-q5_1", name: "ggml-tiny-q5_1.bin", bytes: 1, state: "missing" },
      ],
      voices: ["Luna"], preseeded: false, cacheDirectory: "/cache", outputDirectory: "/state/speech",
    },
    timers: { directory: "/state/projects/0/timers", due: 0 },
  }),
  weatherStatus: async () => ({ tier: "free", key: "none", attribution: "Weather data by Open-Meteo.com (CC BY 4.0)" }),
  settleWeather: async () => {},
  sessions: async () => ({
    window: { from: null, to: null },
    totals: { sessions: 1, subagents: 0, cost: 0.0123, unknownCost: 0, unknownTokens: 0, tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } } },
    rows: [{
      id: "ses_recorded", title: "Recorded session", project: "proj_1", agent: "build", model: "openai/gpt-5",
      outcome: "succeeded", cost: 0.0123, tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } },
      created: 1_790_000_000_000, updated: 1_790_000_100_000, directory: "/project",
    }],
    more: false, trust: "untrusted",
  }),
  grep: async () => { throw new Error("not recorded") },
  installNatives: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
  installSpeech: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
  close: async () => {},
}

const handlers = createHandlers({ provider, manifest, version, hostVersion: "2.6.7", access: "all", now: () => NOW })

/** One handler call, with only what the recorded methods read. */
function call(emitted: string[]): Pick<MethodCall, "account" | "signal" | "unguardedAgents" | "bus"> {
  return {
    account: "default",
    signal: new AbortController().signal,
    unguardedAgents: async () => ({ ok: true as const, agents: [] }),
    bus: {
      name: "utilities",
      emit: async (event: string) => { emitted.push(event); return { ok: true as const, event } },
    } as unknown as MethodCall["bus"],
  }
}

interface RecordedGrantCase {
  readonly name: string
  readonly token: string
  readonly input: unknown
  readonly request: Readonly<Record<string, unknown>>
  readonly store: { readonly used: readonly string[] }
  readonly expect: { readonly ok: boolean; readonly code?: string }
}

interface RecordedGrants {
  readonly publicKey: string
  readonly cases: readonly RecordedGrantCase[]
}

/** A valid grant and the four refusals #40 names, signed by an ephemeral key that is never persisted. */
function recordGrants(): RecordedGrants {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519")
  const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString()
  const input = RPC_INPUTS.plan_timer_delete
  const hash = manifestHash(manifest)
  const consumer = "consumer:fixture"
  const base = {
    key: privateKey,
    kid: "host_2026_12",
    audience: PLUGIN,
    consumer,
    capability: DELETE_CAPABILITY,
    account: "default",
    act: DELETE_ACTION,
    manifest: hash,
    cfm: true as const,
  }
  const request = {
    act: DELETE_ACTION,
    actions: { [DELETE_ACTION]: "required" },
    audience: PLUGIN,
    consumer,
    capability: DELETE_CAPABILITY,
    account: "default",
    scope: {},
    manifest: hash,
    now: GRANT_NOW,
  }
  const token = signGrant({ ...base, input, iat: GRANT_NOW - 5, exp: GRANT_NOW + 55, jti: "utilities_valid_1" })
  return {
    publicKey: publicPem,
    cases: [
      { name: "valid", token, input, request, store: { used: [] }, expect: { ok: true } },
      {
        name: "wrong audience",
        token: signGrant({ ...base, audience: "@we-the-rebel-alliance/other-plugin", input, iat: GRANT_NOW - 5, exp: GRANT_NOW + 55, jti: "utilities_wrong_aud_1" }),
        input,
        request,
        store: { used: [] },
        expect: { ok: false, code: "GRANT_AUDIENCE_MISMATCH" },
      },
      {
        name: "replayed",
        token,
        input,
        request,
        store: { used: ["utilities_valid_1"] },
        expect: { ok: false, code: "GRANT_REPLAYED" },
      },
      {
        name: "expired",
        token: signGrant({ ...base, input, iat: GRANT_NOW - 120, exp: GRANT_NOW - 60, jti: "utilities_expired_1" }),
        input,
        request,
        store: { used: [] },
        expect: { ok: false, code: "GRANT_EXPIRED" },
      },
      {
        name: "digest mismatch",
        token: signGrant({ ...base, input: { name: "other-timer" }, iat: GRANT_NOW - 5, exp: GRANT_NOW + 55, jti: "utilities_digest_1" }),
        input,
        request,
        store: { used: [] },
        expect: { ok: false, code: "GRANT_DIGEST_MISMATCH" },
      },
    ],
  }
}

/** The `kid` named in a compact grant token's header. */
function kidOf(token: string): string {
  const header = JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString("utf8")) as { kid?: unknown }
  return typeof header.kid === "string" ? header.kid : "host"
}

function withoutGrants(value: Record<string, unknown>): Record<string, unknown> {
  const { grants: _grants, ...rest } = value
  return rest
}

describe("conformance fixture", () => {
  test("matches what the handlers answer", async () => {
    const emitted: string[] = []
    const status = await handlers["status"]!.run({}, call(emitted) as MethodCall)
    const plan = await handlers["plan_timer_set"]!.run(RPC_INPUTS.plan_timer_set, call(emitted) as MethodCall)
    await handlers["timer_set"]!.run({}, { ...call(emitted), plan } as MethodCall)
    const deletePlan = (await handlers["plan_timer_delete"]!.run(RPC_INPUTS.plan_timer_delete, call(emitted) as MethodCall)) as Record<string, unknown>
    const deleteCommit = await handlers["timer_delete"]!.run({}, { ...call(emitted), plan: deletePlan } as MethodCall)
    const { method: _method, ...deletePreview } = deletePlan
    const sourceAnswers = {
      "utilities.sessions": { snapshot: { answer: await handlers["sessions_snapshot"]!.run({}, call(emitted) as MethodCall) } },
      "utilities.timers": { snapshot: { answer: await handlers["timers_snapshot"]!.run({}, call(emitted) as MethodCall) } },
      "utilities.weather": { snapshot: { answer: await handlers["weather_snapshot"]!.run({ location: "Synthetic" }, call(emitted) as MethodCall) } },
    }
    const grants = recordGrants()
    const recorded: Record<string, unknown> = {
      $comment: "Recorded from the plugin's own handlers: the status answer, the one bus event a write emits, a valid input per planning read (which T1 uses to reach its commit's permission gate), the non-local utilities.timer.delete preview and commit, the three snapshot source answers, and the five grant cases #40 names signed by a discarded ephemeral key. Regenerate with UPDATE_FIXTURES=1 vitest run test/conformance/fixture.test.ts.",
      plugin: PLUGIN,
      events: { emitted: [...new Set(emitted)].sort(), status },
      actions: [
        {
          id: DELETE_ACTION,
          preview: { answer: deletePreview },
          commit: { answer: deleteCommit },
        },
      ],
      sources: sourceAnswers,
      grants,
      rpc: { inputs: RPC_INPUTS },
      namespace: manifest.plugin.summary,
    }
    if (process.env["UPDATE_FIXTURES"] === "1") writeFileSync(file, `${JSON.stringify(recorded, null, 2)}\n`)
    const committed = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>
    expect(withoutGrants(committed)).toEqual(withoutGrants(recorded))
    const committedGrants = committed["grants"] as RecordedGrants | undefined
    expect(typeof committedGrants?.publicKey).toBe("string")
    expect(committedGrants!.publicKey.trim().length).toBeGreaterThan(0)
    expect(committedGrants!.cases.map((entry) => entry.name)).toEqual(grants.cases.map((entry) => entry.name))
    for (const entry of committedGrants!.cases) {
      const used = new Set(entry.store.used)
      const outcome = await verifyGrant({
        ...entry.request,
        grant: entry.token,
        input: entry.input,
        keys: { keys: { [kidOf(entry.token)]: committedGrants!.publicKey } },
        store: {
          consume: async (claims: { jti: string }) => {
            if (used.has(claims.jti)) return false
            used.add(claims.jti)
            return true
          },
        },
      } as unknown as GrantRequest)
      expect(outcome.ok, entry.name).toBe(entry.expect.ok)
      if (!outcome.ok) expect(outcome.code, entry.name).toBe(entry.expect.code)
    }
  })
})
