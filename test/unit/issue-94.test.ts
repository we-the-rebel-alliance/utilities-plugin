// Issue #94 tests through the plugin's real register() call, handlers and host permission.assert question.
// Uses only synthetic offline programs and a stub fetch; nothing hits the network or plays audio.
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, test } from "vitest"
import { evaluate, type PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import { register } from "@we-the-rebel-alliance/plugin-contract/register"
import { createHandlers } from "../../src/handlers/index.js"
import { manifest, version } from "../../src/manifest.js"
import type { Provider } from "../../src/provider/index.js"
import { createRuntime } from "../../src/provider/runtime.js"
import { fixture, signal } from "../fixtures.js"

const root = fileURLToPath(new URL("../../", import.meta.url))
const cleanups: Array<() => Promise<unknown>> = []
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close()
})

interface TestAgent {
  readonly id: string
  permissions: PermissionRule[]
}
interface RegisteredTool {
  readonly name: string
  readonly execute: (input: Record<string, unknown>, context: never) => Promise<unknown>
}

async function setupHarness(options: {
  readonly access?: "all" | "ask-changes" | "read-only"
  readonly decision: "allow" | "decline"
  readonly fetchImpl?: typeof fetch
  readonly emptyCache?: boolean
}) {
  const f = await fixture()
  cleanups.push(f.cleanup)
  const cacheDir = options.emptyCache ? mkdtempSync(join(tmpdir(), "utilities-empty-cache-")) : f.cache
  if (options.emptyCache) {
    cleanups.push(async () => rmSync(cacheDir, { recursive: true, force: true }))
  }
  const runtime = await createRuntime(f.options({ cacheRoot: cacheDir }))
  if (options.fetchImpl !== undefined) {
    const previousFetch = globalThis.fetch
    globalThis.fetch = options.fetchImpl
    cleanups.push(async () => { globalThis.fetch = previousFetch })
  }
  cleanups.push(() => runtime.close())

  const installCalls: string[] = []
  const provider: Provider = {
    invoke: (tool, input, work) => runtime.invoke(tool, input, work),
    runtimeStatus: work => runtime.status(work),
    weatherStatus: async () => ({ tier: "free", key: "none", attribution: "Weather data by Open-Meteo.com (CC BY 4.0)" }),
    settleWeather: async () => undefined,
    sessions: async () => { throw new Error("not used") },
    grep: async () => { throw new Error("not used") },
    installNatives: async work => {
      installCalls.push("native_install")
      return await runtime.installNatives({ signal: work })
    },
    installSpeech: async work => {
      installCalls.push("speech_install")
      return await runtime.installSpeech({ signal: work })
    },
    close: () => runtime.close(),
  }

  const agents: TestAgent[] = [{ id: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] }]
  const hooks = new Set<(event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>>()
  const tools = new Map<string, RegisteredTool>()
  const asked: string[] = []
  const dataDir = mkdtempSync(join(tmpdir(), "utilities-journal-"))
  cleanups.push(async () => rmSync(dataDir, { recursive: true, force: true }))

  const rulesFor = (): readonly PermissionRule[] => agents[0]?.permissions ?? []
  const ctx = {
    options: { access: options.access ?? "all" },
    agent: {
      async list() { return { data: agents.map(agent => ({ id: agent.id, permissions: [...agent.permissions] })) } },
      async transform(callback: (editor: { list(): TestAgent[]; update(id: string, update: (target: TestAgent) => void): void }) => void) {
        callback({
          list: () => agents,
          update(id, update) {
            const agent = agents.find(entry => entry.id === id)
            if (agent !== undefined) update(agent)
          },
        })
        return { dispose: async () => undefined }
      },
      async get(input: { readonly agentID: string }) {
        const agent = agents.find(entry => entry.id === input.agentID)
        if (agent === undefined) throw new Error(`Agent not found: ${input.agentID}`)
        return { data: { permissions: agent.permissions } }
      },
    },
    tool: {
      async transform(callback: (editor: { namespace(value: unknown): void; add(tool: RegisteredTool): void; list(): readonly RegisteredTool[] }) => void) {
        callback({
          namespace: () => undefined,
          list: () => [...tools.values()],
          add: tool => { tools.set(tool.name, tool) },
        })
        return { dispose: async () => { tools.clear() } }
      },
    },
    session: {
      async get() { return { agent: "build", permissions: [] as PermissionRule[] } },
    },
    permission: {
      async hook(name: string, callback: (event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>) {
        if (name === "evaluate") hooks.add(callback)
        return { dispose: async () => { hooks.delete(callback) } }
      },
      async assert(input: { readonly action: string; readonly resources: readonly string[]; readonly source?: { readonly id: string } }) {
        const rules = rulesFor()
        const resources = input.resources.length === 0 ? ["*"] : input.resources
        let effect: "allow" | "deny" | "ask" = "allow"
        for (const resource of resources) {
          const result = evaluate(rules, input.action, resource)
          if (result === "deny") {
            throw Object.assign(new Error(`Permission denied: ${input.action}`), { _tag: "Permission.DeclinedError" })
          }
          if (result === "ask") effect = "ask"
        }
        const event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } } = {
          effect,
          ...(input.source === undefined ? {} : { source: input.source }),
        }
        for (const callback of hooks) await callback(event)
        if (event.effect === "deny") {
          throw Object.assign(new Error(`Permission denied: ${input.action}`), { _tag: "Permission.DeclinedError" })
        }
        if (event.effect === "ask") {
          asked.push(input.action)
          if (options.decision === "decline") {
            throw Object.assign(new Error(`Permission declined: ${input.action}`), { _tag: "Permission.DeclinedError" })
          }
        }
      },
    },
    rpc: {
      async register() { return { dispose: async () => undefined } },
    },
  }

  const handlers = createHandlers({ provider, manifest, version, hostVersion: "2.6.7", access: options.access ?? "all" })
  mkdirSync(dataDir, { recursive: true })
  const registered = await register(ctx as never, manifest, handlers, {
    telemetry: { version, path: join(dataDir, "events.jsonl") },
    execution: { path: join(dataDir, "execution.sqlite") },
  })
  cleanups.push(() => registered.dispose())

  const callTool = async (name: string, input: Record<string, unknown>) => {
    const tool = tools.get(name)
    if (tool === undefined) throw new Error(`tool ${name} not registered`)
    const result = (await tool.execute(input, {
      sessionID: "ses_example_94",
      messageID: "msg_example_94",
      agent: "build",
      id: `call_${name}`,
      signal: signal(),
      codemode: true,
      progress: async () => undefined,
    } as never)) as { output: unknown }
    return result.output
  }

  return { f, cacheDir, runtime, installCalls, asked, callTool }
}

describe("issue #94 through register() and permission.assert", () => {
  test("native_install: declining the question downloads and writes nothing", async () => {
    let fetches = 0
    const fetchImpl = (async () => {
      fetches += 1
      return new Response("example-binary", { status: 200 })
    }) as unknown as typeof fetch
    const h = await setupHarness({ access: "ask-changes", decision: "decline", fetchImpl, emptyCache: true })
    const planned = (await h.callTool("plan_native_install", {})) as { planId: string }
    expect(typeof planned.planId).toBe("string")
    const result = await h.callTool("native_install", { planId: planned.planId }).then(
      value => ({ ok: true as const, value }),
      error => ({ ok: false as const, error: String(error) }),
    )
    expect(h.asked).toEqual(["utilities.native_install"])
    expect(result.ok).toBe(false)
    expect(h.installCalls).toEqual([])
    expect(fetches).toBe(0)
    expect(readdirSync(h.cacheDir)).toEqual([])
  })

  test("speech_install: declining the question downloads and writes nothing", async () => {
    let fetches = 0
    const fetchImpl = (async () => {
      fetches += 1
      return new Response("example-asset", { status: 200 })
    }) as unknown as typeof fetch
    const h = await setupHarness({ access: "ask-changes", decision: "decline", fetchImpl, emptyCache: true })
    const planned = (await h.callTool("plan_speech_install", {})) as { planId: string }
    expect(typeof planned.planId).toBe("string")
    const result = await h.callTool("speech_install", { planId: planned.planId }).then(
      value => ({ ok: true as const, value }),
      error => ({ ok: false as const, error: String(error) }),
    )
    expect(h.asked).toEqual(["utilities.speech_install"])
    expect(result.ok).toBe(false)
    expect(h.installCalls).toEqual([])
    expect(fetches).toBe(0)
    expect(readdirSync(h.cacheDir)).toEqual([])
  })

  test("utilities.timer.delete is irreversible, keeps the same question count, and declining preserves the timer", async () => {
    const action = manifest.actions.find(entry => entry.id === "utilities.timer.delete")
    expect(action?.effects).toEqual(["irreversible"])
    expect(action?.reversible).toBe(false)
    expect(manifest.methods["timer_delete"]?.effect).toBeUndefined()

    const h = await setupHarness({ access: "ask-changes", decision: "decline" })
    await h.runtime.invoke("timer_set", { name: "example-keep", deadline: "2027-01-01T00:00:00Z" }, signal())
    const planned = (await h.callTool("plan_timer_delete", { name: "example-keep" })) as { planId: string }
    const result = await h.callTool("timer_delete", { planId: planned.planId }).then(
      value => ({ ok: true as const, value }),
      error => ({ ok: false as const, error: String(error) }),
    )
    expect(h.asked).toEqual(["utilities.timer_delete"])
    expect(result.ok).toBe(false)
    const stillThere = await h.runtime.invoke("timer_get", { name: "example-keep" }, signal())
    expect(stillThere).toMatchObject({ name: "example-keep" })
  })

  test("a reminder is not set up as a timer: timer_set only stores a timer record and never alerts", async () => {
    const h = await setupHarness({ access: "all", decision: "allow" })
    const planned = (await h.callTool("plan_timer_set", { name: "example-timer", deadline: "2027-01-01T00:00:00Z" })) as { planId: string }
    await h.callTool("timer_set", { planId: planned.planId })
    const recorded = (await h.f.recorded()) as Array<{ program: string; argv: string[] }>
    expect(recorded.every(entry => entry.program === "time-keep")).toBe(true)
    expect(recorded.some(entry => entry.argv.slice(3, 5).join(" ") === "timer set")).toBe(true)
    expect(recorded.some(entry => /remind|notify|alert|cron|schedul/iu.test(entry.argv.join(" ")))).toBe(false)
    const action = manifest.actions.find(entry => entry.id === "utilities.timer.set")
    expect(action?.description).toContain("never alert")
    expect(readFileSync(join(root, "skills", "utilities-time", "SKILL.md"), "utf8")).toContain("never alert on their own")
  })

  test("allow-by-default: all runs changes without asking, ask-changes asks, and read-only refuses", async () => {
    const allowed = await setupHarness({ access: "all", decision: "allow" })
    await allowed.runtime.invoke("timer_set", { name: "example-allow", deadline: "2027-01-01T00:00:00Z" }, signal())
    const plan = (await allowed.callTool("plan_timer_delete", { name: "example-allow" })) as { planId: string }
    await allowed.callTool("timer_delete", { planId: plan.planId })
    expect(allowed.asked).toEqual([])
    await expect(allowed.runtime.invoke("timer_get", { name: "example-allow" }, signal())).rejects.toMatchObject({ code: "TIMER_NOT_FOUND" })

    const asked = await setupHarness({ access: "ask-changes", decision: "decline" })
    await asked.runtime.invoke("timer_set", { name: "example-keep", deadline: "2027-01-01T00:00:00Z" }, signal())
    const deletePlan = (await asked.callTool("plan_timer_delete", { name: "example-keep" })) as { planId: string }
    await expect(asked.callTool("timer_delete", { planId: deletePlan.planId })).rejects.toThrow(/Permission declined/u)
    expect(asked.asked).toEqual(["utilities.timer_delete"])
    expect((await asked.runtime.invoke("timer_get", { name: "example-keep" }, signal())) as { name: string }).toMatchObject({ name: "example-keep" })

    const readOnly = await setupHarness({ access: "read-only", decision: "allow" })
    await readOnly.runtime.invoke("timer_set", { name: "example-readonly", deadline: "2027-01-01T00:00:00Z" }, signal())
    const readOnlyPlan = (await readOnly.callTool("plan_timer_delete", { name: "example-readonly" })) as { planId: string }
    await expect(readOnly.callTool("timer_delete", { planId: readOnlyPlan.planId })).rejects.toThrow(/PERMISSION_DENIED/u)
    expect(readOnly.asked).toEqual([])
  })

  test("ask-changes declining speech synthesis writes no file", async () => {
    const h = await setupHarness({ access: "ask-changes", decision: "decline" })
    const planned = (await h.callTool("plan_speech_synthesize", { text: "example hello", path: "declined.wav" })) as { planId: string }
    await expect(h.callTool("speech_synthesize", { planId: planned.planId })).rejects.toThrow(/Permission declined/u)
    expect(h.asked).toEqual(["utilities.speech_synthesize"])
    expect(existsSync(join(h.f.project, "declined.wav"))).toBe(false)
  })

  test("a spoken text saved as a file is not played", async () => {
    const h = await setupHarness({ access: "all", decision: "allow" })
    const planned = (await h.callTool("plan_speech_synthesize", { text: "example hello", path: "example-out.wav" })) as { planId: string }
    const answer = (await h.callTool("speech_synthesize", { planId: planned.planId })) as { output: Record<string, unknown> }
    expect(h.asked).toEqual([])
    expect(answer.output["path"]).toBe(join(h.f.project, "example-out.wav"))
    expect(answer.output["played"]).toBeUndefined()
    expect(existsSync(join(h.f.project, "example-out.wav"))).toBe(true)
    expect(statSync(join(h.f.project, "example-out.wav")).size).toBeGreaterThan(44)
    const recorded = (await h.f.recorded()) as Array<{ program: string; argv: string[]; request?: { operation: string } }>
    expect(recorded).toHaveLength(1)
    expect(recorded[0]?.program.startsWith("utilities-speech")).toBe(true)
    expect(recorded[0]?.request?.operation).toBe("synthesize")
    expect(recorded[0]?.argv.join(" ")).not.toMatch(/\bplay\b|afplay|aplay|ffplay|paplay/u)
  })
})
