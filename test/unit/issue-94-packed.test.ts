// Issue #94 acceptance checks through the actual packed ./server entry (dist/index.js unpacked from npm pack).
// Every program, speech asset and download is a synthetic offline fixture in a temporary root; no real install,
// playback or user timer is touched. The package copy swaps only manifest/speech-assets.json for the synthetic pins,
// because the packed release manifest names real release bytes and hashes.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { afterAll, afterEach, describe, expect, test } from "vitest"
import { evaluate, type PermissionRule } from "@we-the-rebel-alliance/plugin-contract/access"
import { detectTarget } from "../../src/provider/backends.js"
import { fixture, NATIVE_TAG, releaseServer } from "../fixtures.js"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const packRoot = realpathSync(mkdtempSync(join(tmpdir(), "utilities-94-pack-")))
const extractRoot = join(packRoot, "extract")
mkdirSync(extractRoot)
const packed = (() => {
  const [entry] = JSON.parse(execFileSync("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", packRoot], { cwd: repo, encoding: "utf8" })) as Array<{ filename: string }>
  if (entry === undefined) throw new Error("npm pack wrote no tarball")
  execFileSync("tar", ["-xzf", join(packRoot, entry.filename), "-C", extractRoot])
  return join(extractRoot, "package")
})()
if (!existsSync(join(packed, "dist", "index.js"))) throw new Error("the packed entry dist/index.js is missing")
afterAll(() => { rmSync(packRoot, { recursive: true, force: true }) })

const cleanups: Array<() => Promise<unknown> | unknown> = []
afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close()
})

type Tool = { readonly name: string; readonly description: string; readonly execute: (input: Record<string, unknown>, context: never) => Promise<unknown> }
interface Agent { readonly id: string; permissions: PermissionRule[] }
const target = detectTarget() as "darwin-arm64" | "darwin-x64" | "linux-x64-gnu" | "linux-arm64-gnu"

/** Every app-owned file and directory under these roots, with mode and file digest: writes are counted by comparing maps. */
function effects(roots: ReadonlyArray<readonly [string, string]>): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (label: string, root: string, relative = "") => {
    const path = relative === "" ? root : join(root, relative)
    let info: ReturnType<typeof lstatSync>
    try { info = lstatSync(path) } catch { return }
    out[`${label}:${relative || "."}`] = `${info.isDirectory() ? "d" : "f"}:${(info.mode & 0o777).toString(8)}${info.isFile() ? `:${info.size}:${createHash("sha256").update(readFileSync(path)).digest("hex")}` : ""}`
    if (info.isDirectory()) for (const name of readdirSync(path).sort()) walk(label, root, relative === "" ? name : `${relative}/${name}`)
  }
  for (const [label, root] of roots) walk(label, root)
  return out
}

interface HarnessOptions {
  readonly access?: "all" | "ask-changes" | "read-only"
  readonly decision?: "allow" | "decline"
}

async function environment(options: { readonly cached: boolean }) {
  const f = await fixture({ target, speech: options.cached ? "cached" : "missing" })
  cleanups.push(f.cleanup)
  const server = await releaseServer()
  cleanups.push(server.close)
  server.use(f.files)
  server.add([...f.nativeFiles, { name: "native.json", content: readFileSync(join(f.root, "manifest", "native.json")) }])
  const packageRoot = join(f.root, "package")
  cpSync(packed, packageRoot, { recursive: true })
  cpSync(join(f.root, "manifest", "speech-assets.json"), join(packageRoot, "manifest", "speech-assets.json"))
  symlinkSync(join(repo, "node_modules"), join(f.root, "node_modules"), "dir")
  const definition = (await import(pathToFileURL(join(packageRoot, "dist", "index.js")).href) as { default: { setup: (context: never) => Promise<() => Promise<void>> } }).default
  const cacheRoot = join(f.root, "xdg-cache", "utilities")
  if (options.cached) {
    cpSync(f.cache, cacheRoot, { recursive: true })
    execFileSync("chmod", ["700", cacheRoot])
    mkdirSync(join(cacheRoot, "native", NATIVE_TAG), { recursive: true, mode: 0o700 })
    cpSync(join(f.root, "manifest", "native.json"), join(cacheRoot, "native", NATIVE_TAG, "native.json"))
  }
  const roots: ReadonlyArray<readonly [string, string]> = [["cache", cacheRoot], ["state", f.state], ["project", f.project], ["package", packageRoot]]
  const open = async (harness: HarnessOptions = {}) => {
    const access = harness.access ?? "all", decision = harness.decision ?? "allow"
    const agents: Agent[] = [{ id: "build", permissions: [{ action: "*", resource: "*", effect: "allow" }] }]
    const hooks = new Set<(event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>>()
    const tools = new Map<string, Tool>()
    const skills = new Map<string, string>()
    const asked: string[] = []
    const data = process.env["XDG_DATA_HOME"], cache = process.env["XDG_CACHE_HOME"]
    process.env["XDG_DATA_HOME"] = join(f.root, "xdg-data")
    process.env["XDG_CACHE_HOME"] = join(f.root, "xdg-cache")
    let dispose: () => Promise<void>
    try {
      const context = {
        app: { version: "2.6.7" },
        options: { access, stateRoot: f.state },
        location: { project: { id: "project-a", directory: f.project }, directory: f.project },
        agent: {
          async list() { return { data: agents.map(agent => ({ id: agent.id, permissions: [...agent.permissions] })) } },
          async transform(callback: (editor: { list(): Agent[]; update(id: string, update: (target: Agent) => void): void }) => void) {
            callback({ list: () => agents, update(id, update) { const agent = agents.find(entry => entry.id === id); if (agent !== undefined) update(agent) } })
            return { dispose: async () => undefined }
          },
          async get(input: { readonly agentID: string }) {
            const agent = agents.find(entry => entry.id === input.agentID)
            if (agent === undefined) throw new Error(`Agent not found: ${input.agentID}`)
            return { data: { permissions: agent.permissions } }
          },
        },
        tool: {
          async transform(callback: (editor: { namespace(value: unknown): void; add(tool: Tool): void; list(): readonly Tool[] }) => void) {
            callback({ namespace: () => undefined, list: () => [...tools.values()], add: tool => { tools.set(tool.name, tool) } })
            return { dispose: async () => { tools.clear() } }
          },
        },
        skill: {
          async transform(callback: (editor: { add(skill: { id: string }): void }) => void) {
            callback({ add: skill => { skills.set(skill.id, skill.id) } })
            return { dispose: async () => { skills.clear() } }
          },
        },
        session: {
          async get() { return { agent: "build", permissions: [] as PermissionRule[] } },
          async list() { return { data: [] } },
        },
        permission: {
          async hook(name: string, callback: (event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } }) => void | Promise<void>) {
            if (name === "evaluate") hooks.add(callback)
            return { dispose: async () => { hooks.delete(callback) } }
          },
          async assert(input: { readonly action: string; readonly resources: readonly string[]; readonly source?: { readonly id: string } }) {
            const rules = agents[0]?.permissions ?? []
            const resources = input.resources.length === 0 ? ["*"] : input.resources
            let effect: "allow" | "deny" | "ask" = "allow"
            for (const resource of resources) {
              const result = evaluate(rules, input.action, resource)
              if (result === "deny") throw Object.assign(new Error(`Permission denied: ${input.action}`), { _tag: "Permission.DeclinedError" })
              if (result === "ask") effect = "ask"
            }
            const event: { effect: "allow" | "deny" | "ask"; source?: { readonly id: string } } = { effect, ...(input.source === undefined ? {} : { source: input.source }) }
            for (const callback of hooks) await callback(event)
            if (event.effect === "deny") throw Object.assign(new Error(`Permission denied: ${input.action}`), { _tag: "Permission.DeclinedError" })
            if (event.effect === "ask") {
              asked.push(input.action)
              if (decision === "decline") throw Object.assign(new Error(`Permission declined: ${input.action}`), { _tag: "Permission.DeclinedError" })
            }
          },
        },
        rpc: { async register() { return { dispose: async () => undefined } } },
        integration: {
          async transform(callback: (editor: { update(...args: unknown[]): void; method: { update(...args: unknown[]): void } }) => void) {
            callback({ update: () => undefined, method: { update: () => undefined } })
            return { dispose: async () => undefined }
          },
          connection: { async active() { return undefined }, async resolve() { return undefined }, async status() { return undefined } },
        },
      }
      dispose = await definition.setup(context as never)
    } finally {
      if (data === undefined) delete process.env["XDG_DATA_HOME"]; else process.env["XDG_DATA_HOME"] = data
      if (cache === undefined) delete process.env["XDG_CACHE_HOME"]; else process.env["XDG_CACHE_HOME"] = cache
    }
    let closed = false
    const close = async () => { if (closed) return; closed = true; await dispose() }
    cleanups.push(close)
    const callTool = async (name: string, input: Record<string, unknown>) => {
      const tool = tools.get(name)
      if (tool === undefined) throw new Error(`tool ${name} not registered`)
      const result = (await tool.execute(input, {
        sessionID: "ses_example_94_packed", messageID: "msg_example_94_packed", agent: "build", id: `call_${name}`,
        signal: new AbortController().signal, codemode: true, progress: async () => undefined,
      } as never)) as { output: unknown }
      return result.output
    }
    return { close, callTool, tools, skills, asked }
  }
  return { f, server, packageRoot, cacheRoot, roots, open, recorded: () => f.recorded() }
}

const failure = (work: Promise<unknown>) => work.then(
  value => ({ ok: true as const, value }),
  (error: unknown) => ({ ok: false as const, error: String(error) }),
)
const requestTotal = (server: { readonly requests: ReadonlyMap<string, number> }) => [...server.requests.values()].reduce((total, count) => total + count, 0)

describe("issue #94 through the actual packed server entry", () => {
  test("declining valid native_install and speech_install plans downloads and writes nothing", async () => {
    const env = await environment({ cached: false })
    const h = await env.open({ access: "ask-changes", decision: "decline" })
    const before = effects(env.roots)

    const native = (await h.callTool("plan_native_install", {})) as { planId: string; method: string; output: { platform: string; modules: string[] } }
    expect(native.method).toBe("native_install")
    expect(typeof native.planId).toBe("string")
    expect(native.output).toEqual({ platform: target, modules: ["time-keep", "weather-signal"] })
    expect(effects(env.roots)).toEqual(before)
    expect(requestTotal(env.server)).toBe(0)

    const speech = (await h.callTool("plan_speech_install", {})) as { planId: string; method: string; output: { platform: string; assets: unknown[] } }
    expect(speech.method).toBe("speech_install")
    expect(typeof speech.planId).toBe("string")
    expect(speech.output.platform).toBe(target)
    expect(speech.output.assets).toHaveLength(5)
    expect(effects(env.roots)).toEqual(before)
    expect(requestTotal(env.server)).toBe(0)
    expect(await env.recorded()).toEqual([])

    const declinedNative = await failure(h.callTool("native_install", { planId: native.planId }))
    expect(declinedNative.ok).toBe(false)
    expect(h.asked).toEqual(["utilities.native_install"])
    expect(effects(env.roots)).toEqual(before)
    expect(requestTotal(env.server)).toBe(0)

    const declinedSpeech = await failure(h.callTool("speech_install", { planId: speech.planId }))
    expect(declinedSpeech.ok).toBe(false)
    expect(h.asked).toEqual(["utilities.native_install", "utilities.speech_install"])
    expect(effects(env.roots)).toEqual(before)
    expect(requestTotal(env.server)).toBe(0)
    expect(await env.recorded()).toEqual([])
  })

  test("accepted synthetic installs replay as one installation each across a restart", async () => {
    const env = await environment({ cached: false })
    const h = await env.open({ access: "all" })
    const planNative = (await h.callTool("plan_native_install", {})) as { planId: string; output: unknown }
    expect(requestTotal(env.server)).toBe(0)
    const nativeAnswer = (await h.callTool("native_install", { planId: planNative.planId })) as { output: { downloaded: Array<{ name: string; bytes: number }>; bytes: number; cacheDirectory: string } }
    expect(nativeAnswer.output.downloaded.map(entry => entry.name)).toEqual(["time-keep", "weather-signal"])
    expect(nativeAnswer.output.downloaded.every(entry => entry.bytes > 0)).toBe(true)
    expect(nativeAnswer.output.cacheDirectory).toBe(env.cacheRoot)
    expect(env.server.requests.get("native.json")).toBe(1)
    expect(env.server.requests.get(`time-keep-${target}.gz`)).toBe(1)
    expect(env.server.requests.get(`weather-signal-${target}.gz`)).toBe(1)
    const nativeEffects = effects(env.roots)
    for (const module of ["time-keep", "weather-signal"]) {
      expect(existsSync(join(env.cacheRoot, "native", NATIVE_TAG, module, target, module))).toBe(true)
    }

    const planSpeech = (await h.callTool("plan_speech_install", {})) as { planId: string }
    expect(effects(env.roots)).toEqual(nativeEffects)
    expect(requestTotal(env.server)).toBe(3)
    const speechAnswer = (await h.callTool("speech_install", { planId: planSpeech.planId })) as { output: { downloaded: Array<{ name: string; bytes: number }>; bytes: number; cacheDirectory: string } }
    expect(speechAnswer.output.downloaded.map(entry => entry.name)).toEqual([`utilities-speech-${target}`, "ggml-tiny-q5_1.bin", "kitten_tts_nano_v0_8.onnx", "voices.npz", "config.json"])
    expect(speechAnswer.output.downloaded.every(entry => entry.bytes > 0)).toBe(true)
    const speechEffects = effects(env.roots)
    expect(requestTotal(env.server)).toBe(8)
    for (const name of speechAnswer.output.downloaded.map(entry => entry.name)) expect(env.server.requests.get(name)).toBe(1)

    const replayNative = (await h.callTool("native_install", { planId: planNative.planId })) as { output: unknown }
    expect(replayNative.output).toEqual(nativeAnswer.output)
    const replaySpeech = (await h.callTool("speech_install", { planId: planSpeech.planId })) as { output: unknown }
    expect(replaySpeech.output).toEqual(speechAnswer.output)
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(requestTotal(env.server)).toBe(8)
    await h.close()

    const restarted = await env.open({ access: "all" })
    const afterRestartNative = (await restarted.callTool("native_install", { planId: planNative.planId })) as { output: unknown }
    const afterRestartSpeech = (await restarted.callTool("speech_install", { planId: planSpeech.planId })) as { output: unknown }
    expect(afterRestartNative.output).toEqual(nativeAnswer.output)
    expect(afterRestartSpeech.output).toEqual(speechAnswer.output)
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(requestTotal(env.server)).toBe(8)

    const freshNativePlan = (await restarted.callTool("plan_native_install", {})) as { planId: string }
    const freshNative = (await restarted.callTool("native_install", { planId: freshNativePlan.planId })) as { output: { downloaded: unknown[]; bytes: number } }
    expect(freshNative.output.downloaded).toEqual([])
    expect(freshNative.output.bytes).toBe(0)
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(requestTotal(env.server)).toBe(8)
  })

  test("a timer is a stored deadline, never an alert or countdown, and its set plan replays once across restart", async () => {
    const env = await environment({ cached: true })
    const h = await env.open({ access: "all" })
    const setAction = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).capabilities.actions.find((action: { id: string }) => action.id === "utilities.timer.set")
    expect(setAction.effects).toEqual(["local"])
    expect(setAction.reversible).toBe(false)
    expect(setAction.description).toContain("never alert")
    expect(h.tools.get("plan_timer_set")?.description).toContain("never alert")
    expect(h.tools.get("timer_check")?.description).toContain("Call when the user asks about reminders")
    expect(h.tools.get("timer_check")?.description).toContain("never alert on their own")
    const timeSkill = readFileSync(join(repo, "skills", "utilities-time", "SKILL.md"), "utf8")
    expect(timeSkill).toContain("never alert on their own")
    expect(timeSkill).toContain("not a live countdown")
    expect(timeSkill).toContain("Relative durations such as \"5 minutes\" are not a deadline and are refused")

    const relative = await failure(h.callTool("plan_timer_set", { name: "example-relative", deadline: "5 minutes" }))
    expect(relative.ok).toBe(false)
    expect(String(relative.ok ? "" : relative.error)).toContain("INPUT_INVALID")
    expect(await env.recorded()).toEqual([])

    const planned = (await h.callTool("plan_timer_set", { name: "example-timer", deadline: "2027-01-01T00:00:00Z", description: "a stored deadline", tags: ["work"] })) as { planId: string; output: unknown }
    expect(effects(env.roots)["state:."]).toMatch(/^d:700$/)
    const committed = (await h.callTool("timer_set", { planId: planned.planId })) as { output: Record<string, unknown> }
    expect(committed.output).toMatchObject({ name: "example-timer", tags: ["work"], status: "pending" })
    expect(committed.output).not.toHaveProperty("countdown")
    expect(committed.output).not.toHaveProperty("alerts")
    const calls = await env.recorded()
    expect(calls).toHaveLength(2)
    expect(calls.every(call => call.program === "time-keep")).toBe(true)
    expect(calls.filter(call => call.argv.slice(3, 5).join(" ") === "timer set")).toHaveLength(1)
    expect(calls.find(call => call.argv.slice(3, 5).join(" ") === "timer set")?.argv.slice(-3)).toEqual(["--", "example-timer", "2027-01-01T00:00:00Z"])
    expect(calls.some(call => /remind|notify|alert|play|afplay|aplay|ffplay|paplay|cron|schedul/iu.test(call.argv.join(" ")))).toBe(false)
    const setEffects = effects(env.roots)

    const check = (await h.callTool("timer_check", { limit: 20 })) as { count: number; timers: unknown[] }
    expect(check).toMatchObject({ count: 0, timers: [] })
    expect(effects(env.roots)).toEqual(setEffects)
    expect(await env.recorded()).toHaveLength(3)
    await h.close()

    const restarted = await env.open({ access: "all" })
    const replayed = (await restarted.callTool("timer_set", { planId: planned.planId })) as { output: unknown }
    expect(replayed.output).toEqual(committed.output)
    expect(effects(env.roots)).toEqual(setEffects)
    expect(await env.recorded()).toHaveLength(3)
    const listed = (await restarted.callTool("timer_list", {})) as { count: number; timers: Array<{ name: string }> }
    expect(listed.count).toBe(1)
    expect(listed.timers.map(timer => timer.name)).toEqual(["example-timer"])
  })

  test("timer deletion is classified, previewed and reported as irreversible, with its delete plan replaying once across restart", async () => {
    const env = await environment({ cached: true })
    const h = await env.open({ access: "all" })
    const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { capabilities: { actions: Array<{ id: string; description: string; effects: string[]; reversible: boolean; preview: string; commit: string }>; methods: Record<string, { class: string; effect?: string }> } }
    const action = manifest.capabilities.actions.find(entry => entry.id === "utilities.timer.delete")
    expect(action?.effects).toEqual(["irreversible"])
    expect(action?.reversible).toBe(false)
    expect(action?.description).toMatch(/permanent|cannot be undone/iu)
    expect(manifest.capabilities.methods["timer_delete"]).toMatchObject({ class: "delete", commits: "plan_timer_delete" })
    expect(manifest.capabilities.methods["timer_delete"]?.effect).toBeUndefined()
    expect(manifest.capabilities.actions.some(entry => /undo/iu.test(entry.id))).toBe(false)
    expect(readFileSync(join(repo, "skills", "utilities-time", "SKILL.md"), "utf8")).toContain("no undo")
    expect(readFileSync(join(repo, "docs", "capabilities.md"), "utf8")).toContain("Four local actions and one irreversible action")

    const setPlan = (await h.callTool("plan_timer_set", { name: "example-delete", deadline: "2027-01-01T00:00:00Z", tags: ["a", "b"] })) as { planId: string }
    await h.callTool("timer_set", { planId: setPlan.planId })
    const deletePlan = (await h.callTool("plan_timer_delete", { name: "example-delete" })) as { planId: string; output: { name: string }; changes: string[] }
    expect(deletePlan.output).toEqual({ name: "example-delete" })
    expect(deletePlan.changes.join(" ")).toMatch(/permanent|irreversible|cannot be undone/iu)
    const beforeDelete = effects(env.roots)

    const deleted = (await h.callTool("timer_delete", { planId: deletePlan.planId })) as { output: Record<string, unknown> }
    expect(deleted.output).toEqual({ name: "example-delete", deleted: true, deleted_tags: 2 })
    const gone = await failure(h.callTool("timer_get", { name: "example-delete" }))
    expect(gone.ok).toBe(false)
    expect(String(gone.ok ? "" : gone.error)).toContain("TIMER_NOT_FOUND")
    const afterDelete = effects(env.roots)
    expect(afterDelete).not.toEqual(beforeDelete)
    const callsAfterDelete = (await env.recorded()).length
    await h.close()

    const restarted = await env.open({ access: "all" })
    const replay = (await restarted.callTool("timer_delete", { planId: deletePlan.planId })) as { output: unknown }
    expect(replay.output).toEqual(deleted.output)
    expect(effects(env.roots)).toEqual(afterDelete)
    expect(await env.recorded()).toHaveLength(callsAfterDelete)
    const stillGone = await failure(restarted.callTool("timer_get", { name: "example-delete" }))
    expect(stillGone.ok).toBe(false)
    expect(String(stillGone.ok ? "" : stillGone.error)).toContain("TIMER_NOT_FOUND")

    // Recovery is only a new, explicit write from values the user still knows; nothing restores the deleted record.
    const recreatePlan = (await restarted.callTool("plan_timer_set", { name: "example-delete", deadline: "2027-02-01T00:00:00Z", description: "recreated", tags: [] })) as { planId: string }
    await restarted.callTool("timer_set", { planId: recreatePlan.planId })
    const recreated = (await restarted.callTool("timer_get", { name: "example-delete" })) as Record<string, unknown>
    expect(recreated).toMatchObject({ name: "example-delete", deadline_utc: "2027-02-01T00:00:00Z", description: "recreated", tags: [] })
  })

  test("speech synthesizes exactly one requested file, never plays it, and replays once across restart", async () => {
    const env = await environment({ cached: true })
    const h = await env.open({ access: "all" })
    const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { capabilities: { actions: Array<{ id: string; description: string; input: { properties: Record<string, unknown>; additionalProperties: boolean }; output: unknown }> } }
    const action = manifest.capabilities.actions.find(entry => entry.id === "utilities.speech.synthesize")
    expect(Object.keys(action?.input.properties ?? {}).sort()).toEqual(["path", "text", "voice"])
    expect(action?.input.additionalProperties).toBe(false)
    expect(action?.description).toContain("never plays")
    expect(h.tools.get("plan_speech_synthesize")?.description).toContain("It writes nothing")
    expect(h.tools.get("speech_synthesize")?.description).toContain("spoken WAV")
    expect(readFileSync(join(repo, "skills", "utilities-speech", "SKILL.md"), "utf8")).toContain("never play audio")

    // Stand-ins named like common players are present on PATH, so a playback attempt would be counted, not silent.
    const bin = join(env.f.root, "fake-bin")
    mkdirSync(bin, { recursive: true })
    const played = join(env.f.root, "played.txt")
    for (const name of ["afplay", "aplay", "ffplay", "paplay"]) {
      writeFileSync(join(bin, name), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(played)}, '${name}\\n')\n`, { mode: 0o755 })
    }
    const oldPath = process.env["PATH"]
    process.env["PATH"] = `${bin}:${oldPath ?? ""}`
    cleanups.push(() => { if (oldPath === undefined) delete process.env["PATH"]; else process.env["PATH"] = oldPath })

    const before = effects(env.roots)
    const planned = (await h.callTool("plan_speech_synthesize", { text: "example hello", path: "example-out.wav" })) as { planId: string; output: Record<string, unknown> }
    expect(planned.output).toMatchObject({ text: "example hello", voice: "Luna", path: "example-out.wav" })
    expect(effects(env.roots)).toEqual(before)
    expect(await env.recorded()).toEqual([])
    expect(requestTotal(env.server)).toBe(0)

    const answer = (await h.callTool("speech_synthesize", { planId: planned.planId })) as { output: Record<string, unknown> }
    expect(answer.output["path"]).toBe(join(env.f.project, "example-out.wav"))
    expect(answer.output["bytes"]).toBeGreaterThan(44)
    expect(answer.output).not.toHaveProperty("played")
    expect(readdirSync(env.f.project)).toEqual(["example-out.wav"])
    expect(statSync(join(env.f.project, "example-out.wav")).size).toBe(answer.output["bytes"])
    expect(existsSync(played)).toBe(false)
    const speechEffects = effects(env.roots)
    const calls = await env.recorded()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.program).toBe(`utilities-speech-${target}`)
    expect(calls[0]?.request?.operation).toBe("synthesize")
    expect(calls[0]?.argv.join(" ")).not.toMatch(/\bplay\b|afplay|aplay|ffplay|paplay/u)
    const playedAfter = existsSync(played)

    const replayed = (await h.callTool("speech_synthesize", { planId: planned.planId })) as { output: unknown }
    expect(replayed.output).toEqual(answer.output)
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(await env.recorded()).toHaveLength(1)
    expect(existsSync(played)).toBe(playedAfter)
    await h.close()

    const restarted = await env.open({ access: "all" })
    const afterRestart = (await restarted.callTool("speech_synthesize", { planId: planned.planId })) as { output: unknown }
    expect(afterRestart.output).toEqual(answer.output)
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(await env.recorded()).toHaveLength(1)
    expect(readdirSync(env.f.project)).toEqual(["example-out.wav"])
    expect(existsSync(played)).toBe(playedAfter)

    const retryPlan = (await restarted.callTool("plan_speech_synthesize", { text: "again", path: "example-out.wav" })) as { planId: string }
    const duplicate = await failure(restarted.callTool("speech_synthesize", { planId: retryPlan.planId }))
    expect(duplicate.ok).toBe(false)
    expect(String(duplicate.ok ? "" : duplicate.error)).toContain("OUTPUT_EXISTS")
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(await env.recorded()).toHaveLength(1)
    expect(existsSync(played)).toBe(playedAfter)
  })
})
