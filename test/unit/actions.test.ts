import { describe, expect, test } from "vitest"
import * as z from "zod"
import type { MethodCall } from "@we-the-rebel-alliance/plugin-contract/register"
import { PLAN_OUTPUT } from "@we-the-rebel-alliance/plugin-contract/register"
import { ACTIONS } from "../../src/handlers/action-schemas.js"
import { createHandlers } from "../../src/handlers/index.js"
import { actionInput, outputJson } from "../../src/handlers/schema.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import { calendar } from "../fixtures.js"

/** The programs and the runtime answer, and every call the plan reads make. */
const timer = {
  name: "review", deadline_utc: "2027-01-01T00:00:00Z", original_deadline: "2027-01-01T00:00:00Z", timezone: "UTC",
  tags: [], created_at_utc: "2026-12-06T12:00:00Z", updated_at_utc: "2026-12-06T12:00:00Z", status: "pending",
  overdue: false, remaining_seconds: 1, remaining: "1s",
}
function provider(calls: string[] = []): Provider {
  return {
    invoke: async (tool) => {
      calls.push(tool)
      return tool === "timer_set" ? timer : calendar
    },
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
      timers: { directory: "/state/timers", due: 0 },
    }),
    weatherStatus: async () => ({ tier: "free", key: "none", attribution: "Weather data by Open-Meteo.com (CC BY 4.0)" }),
    settleWeather: async () => {},
    sessions: async () => { throw new Error("not used") },
    grep: async () => { throw new Error("not used") },
    installNatives: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
    installSpeech: async () => ({ downloaded: [], bytes: 0, cacheDirectory: "/cache" }),
    close: async () => {},
  }
}
function call(emitted: string[] = []): MethodCall {
  return {
    sessionID: "session", agent: "agent", messageID: "message", id: "call", door: "tool",
    progress: async () => {},
    account: "default", signal: new AbortController().signal, plan: undefined,
    unguardedAgents: async () => ({ ok: true as const, agents: [] }),
    bus: { name: "utilities", emit: async (event: string) => { emitted.push(event); return { ok: true as const, event } } },
  } as unknown as MethodCall
}

/** Every property, at any depth, that a caller supplies without a title. */
function untitled(value: unknown, at = "input", out: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) untitled(item, `${at}[${index}]`, out)
    return out
  }
  if (value === null || typeof value !== "object") return out
  const node = value as Record<string, unknown>
  const properties = node["properties"]
  if (properties !== null && typeof properties === "object" && !Array.isArray(properties)) {
    for (const [name, held] of Object.entries(properties as Record<string, unknown>)) {
      if (typeof (held as Record<string, unknown>)["title"] !== "string") out.push(`${at}.${name}`)
      untitled(held, `${at}.${name}`, out)
    }
  }
  for (const key of ["items", "prefixItems", "oneOf", "anyOf", "allOf", "$defs", "definitions"]) {
    if (Object.hasOwn(node, key)) untitled(node[key], `${at}.${key}`, out)
  }
  return out
}

describe("declared actions", () => {
  test("every write-capable method is a commit of exactly one action", () => {
    const commits = ACTIONS.map(action => action.commit)
    for (const [name, item] of Object.entries(manifest.methods)) {
      if (item.class === "read") continue
      expect(commits.filter(commit => commit === name), name).toHaveLength(1)
    }
    expect(manifest.actions).toHaveLength(ACTIONS.length)
  })

  test("timer actions apply to the declared timers snapshot source", () => {
    for (const id of ["utilities.timer.set", "utilities.timer.delete"]) {
      const action = manifest.actions.find(entry => entry.id === id)
      expect(action?.appliesTo?.sources, id).toEqual(["utilities.timers"])
      expect(manifest.sources.some(source => source.id === "utilities.timers"), id).toBe(true)
    }
  })

  test("each action's preview is a planning read and its commit names it", () => {
    for (const action of ACTIONS) {
      const declared = manifest.actions.find(entry => entry.id === action.id)
      expect(declared, action.id).toBeDefined()
      expect(declared).toMatchObject({ effects: [action.id === "utilities.timer.delete" ? "irreversible" : "local"], reversible: false, preview: action.preview, commit: action.commit })
      expect(manifest.methods[action.preview]).toMatchObject({ class: "read", plans: true })
      expect(manifest.methods[action.commit]).toMatchObject({ commits: action.preview })
      expect(manifest.methods[action.preview]!.class).toBe("read")
      expect(manifest.methods[action.commit]!.class).not.toBe("read")
    }
  })

  test("every action has a title, one-sentence description, explicit effects and no unsupported undo claim", () => {
    const classes = new Map([
      ["utilities.timer.set", "write"],
      ["utilities.timer.delete", "delete"],
      ["utilities.speech.synthesize", "export"],
      ["utilities.native.install", "admin"],
      ["utilities.speech.install", "admin"],
    ])
    expect(manifest.actions).toHaveLength(classes.size)
    for (const action of manifest.actions) {
      expect(action.title.trim(), action.id).not.toBe("")
      expect(action.title.length, action.id).toBeLessThanOrEqual(80)
      expect(action.description.trim(), action.id).not.toBe("")
      expect(action.description.length, action.id).toBeLessThanOrEqual(500)
      expect(/[\r\n]/.test(action.title + action.description), action.id).toBe(false)
      expect(action.reversible, action.id).toBe(false)
      expect(action.undo, action.id).toBeUndefined()
      expect(action.effects, action.id).toEqual([action.id === "utilities.timer.delete" ? "irreversible" : "local"])
      expect(action.preview, action.id).not.toBe(action.commit)
      expect(manifest.methods[action.commit]!.class, action.id).toBe(classes.get(action.id))
    }
  })

  test("each declared input and output is the schema the handlers publish", () => {
    for (const action of ACTIONS) {
      const declared = manifest.actions.find(entry => entry.id === action.id)!
      expect(declared.input, action.id).toEqual(actionInput(action.input))
      expect(declared.output, action.id).toEqual(outputJson(action.output))
    }
  })

  test("every property of every declared action input has a title", () => {
    for (const action of ACTIONS) {
      const declared = manifest.actions.find(entry => entry.id === action.id)!
      expect(untitled(declared.input), action.id).toEqual([])
    }
  })

  test("a plan writes nothing and its commit writes only what the preview showed", async () => {
    const calls: string[] = []
    const handlers = createHandlers({ provider: provider(calls), manifest, version, hostVersion: "2.6.7", access: "all" })
    const emitted: string[] = []
    const planParser = z.fromJSONSchema(PLAN_OUTPUT as never)
    for (const action of ACTIONS) {
      const plan = await handlers[action.preview]!.run(
        action.id === "utilities.timer.set" ? { name: "review", deadline: "2027-01-01T00:00:00Z" }
          : action.id === "utilities.timer.delete" ? { name: "review" }
          : action.id === "utilities.speech.synthesize" ? { text: "hello" }
          : {},
        call(emitted),
      ) as { method: string; output: unknown; trust: string }
      expect(plan, action.id).toMatchObject({ method: action.commit, trust: "untrusted" })
      expect(plan, action.id).not.toHaveProperty("planId")
      expect(planParser.safeParse({ planId: "plan", ...plan }).success, action.id).toBe(true)
      expect(z.fromJSONSchema(declaredOutput(action.id) as never).safeParse(plan.output).success, action.id).toBe(true)
    }
    expect(calls).toEqual([])
    expect(emitted).toEqual([])
    const handlersAfter = createHandlers({ provider: provider(calls), manifest, version, hostVersion: "2.6.7", access: "all" })
    const plan = await handlersAfter["plan_timer_set"]!.run({ name: "review", deadline: "2027-01-01T00:00:00Z" }, call(emitted)) as { output: unknown }
    const answer = await handlersAfter["timer_set"]!.run({}, { ...call(emitted), plan } as never) as { output: unknown; trust: string }
    expect(answer.trust).toBe("untrusted")
    expect(z.fromJSONSchema(declaredOutput("utilities.timer.set") as never).safeParse(answer.output).success).toBe(true)
    expect(calls).toContain("timer_set")
    expect(emitted).toEqual(["changed"])
  })

  test("a timer plan shows exactly the timer the commit writes", async () => {
    const handlers = createHandlers({ provider: provider(), manifest, version, hostVersion: "2.6.7", access: "all" })
    const answer = await handlers["plan_timer_set"]!.run({ name: "review", deadline: "2027-01-01T00:00:00Z", tags: ["work"] }, call()) as { output: Record<string, unknown> }
    expect(answer.output).toEqual({ name: "review", deadline: "2027-01-01T00:00:00Z", tags: ["work"], replace: false })
  })

  test("a long but valid speech path stays within the plan's 500-character change limit", async () => {
    const handlers = createHandlers({ provider: provider(), manifest, version, hostVersion: "2.6.7", access: "all" })
    const path = `${"a".repeat(590)}.wav`
    const plan = await handlers["plan_speech_synthesize"]!.run({ text: "hello", path }, call()) as { output: { path?: string }; changes: string[] }
    expect(plan.output.path).toBe(path)
    expect(plan.changes[0]!.length).toBeLessThanOrEqual(500)
    expect(z.fromJSONSchema(PLAN_OUTPUT as never).safeParse({ planId: "plan", ...plan }).success).toBe(true)
  })

  test("a plan refuses input its provider schema refuses, before a plan can be minted", async () => {
    const handlers = createHandlers({ provider: provider(), manifest, version, hostVersion: "2.6.7", access: "all" })
    const cases: readonly (readonly [string, Record<string, unknown>])[] = [
      ["plan_timer_set", { name: "  padded  ", deadline: "not-a-date" }],
      ["plan_timer_delete", { name: "  padded  " }],
      ["plan_speech_synthesize", { text: "hello", path: "out.mp3" }],
    ]
    for (const [method, input] of cases) {
      const error = await handlers[method]!.run(input, call()).catch(thrown => thrown)
      expect(String(error), method).toContain("INPUT_INVALID")
    }
  })

  test("a commit refuses a missing or invalid plan before it touches the provider or emits", async () => {
    const calls: string[] = []
    const emitted: string[] = []
    const handlers = createHandlers({ provider: provider(calls), manifest, version, hostVersion: "2.6.7", access: "all" })
    for (const commit of ["timer_set", "timer_delete", "speech_synthesize", "native_install", "speech_install"]) {
      const missing = await handlers[commit]!.run({}, call(emitted)).catch(thrown => thrown)
      expect(String(missing), commit).toContain("INPUT_INVALID")
      expect(String(missing), commit).toContain("The plan carries no output")
      const invalid = await handlers[commit]!.run({}, { ...call(emitted), plan: { output: {} } } as never).catch(thrown => thrown)
      expect(String(invalid), commit).toContain("INPUT_INVALID")
    }
    expect(calls).toEqual([])
    expect(emitted).toEqual([])
  })
})

/** One action's declared output schema, as the manifest holds it. */
function declaredOutput(id: string): unknown {
  return manifest.actions.find(action => action.id === id)!.output
}
