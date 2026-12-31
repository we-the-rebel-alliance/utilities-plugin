// Issue #94 acceptance checks through the actual packed ./server entry (dist/index.js unpacked from npm pack).
// Each phase runs in a fresh real embedded OpenCode 2.6.7 host through @opencode/sdk and its real permission doors.
// Every program, speech asset and download is a synthetic offline fixture in a temporary root; no real install,
// playback or user timer is touched. The package copy swaps only manifest/speech-assets.json for the synthetic pins and
// drops any generated manifest/native.json, because a release tree carries neither.
import { execFile, execFileSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { promisify } from "node:util"
import { afterAll, afterEach, describe, expect, test } from "vitest"
import { detectTarget } from "../../src/provider/backends.js"
import { fixture, NATIVE_TAG, releaseServer } from "../fixtures.js"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const probe = join(repo, "test/support/issue-94-host.mjs")
const runProbe = promisify(execFile)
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

const target = detectTarget() as "darwin-arm64" | "darwin-x64" | "linux-x64-gnu" | "linux-arm64-gnu"

interface Step {
  readonly key?: string
  readonly method: string
  readonly input?: Record<string, unknown>
  readonly planFrom?: string
  readonly ask?: "approve" | "deny"
}
interface StepResult {
  readonly ok: boolean
  readonly value?: any
  readonly code?: string
  readonly message?: string
}
interface ProbeOutput {
  readonly results: Record<string, StepResult>
  readonly prompts: ReadonlyArray<{ readonly action: string; readonly decision: string }>
  readonly failure?: string
  readonly crashed?: boolean
}
interface CrashHook {
  readonly on: "rename" | "writeFile"
  readonly path?: string
  readonly under?: string
}
interface HarnessOptions {
  readonly access?: "all" | "ask-changes" | "read-only"
  readonly path?: string
  readonly crash?: CrashHook
  readonly expectCrash?: boolean
}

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

async function environment(options: { readonly cached: boolean }) {
  const f = await fixture({ target, speech: options.cached ? "cached" : "missing" })
  cleanups.push(f.cleanup)
  const server = await releaseServer()
  cleanups.push(server.close)
  server.use(f.files)
  server.add([...f.nativeFiles, { name: "native.json", content: readFileSync(join(f.root, "manifest", "native.json")) }])
  const packageRoot = join(f.root, "package")
  // A release tarball has no generated native manifest. Exclude one a checkout's build may have packed, so the
  // synthetic package never mixes real release pins with the synthetic fixture; installs fetch the synthetic manifest
  // and cached fixtures use only its coherent synthetic pins.
  cpSync(packed, packageRoot, {
    recursive: true,
    filter: source => !source.endsWith(join("manifest", "native.json")),
  })
  rmSync(join(packageRoot, "manifest", "native.json"), { force: true })
  expect(existsSync(join(packageRoot, "manifest", "native.json"))).toBe(false)
  cpSync(join(f.root, "manifest", "speech-assets.json"), join(packageRoot, "manifest", "speech-assets.json"))
  symlinkSync(join(repo, "node_modules"), join(f.root, "node_modules"), "dir")
  const cacheRoot = join(f.root, "xdg-cache", "utilities")
  if (options.cached) {
    cpSync(f.cache, cacheRoot, { recursive: true })
    chmodSync(cacheRoot, 0o700)
    mkdirSync(join(cacheRoot, "native", NATIVE_TAG), { recursive: true, mode: 0o700 })
    cpSync(join(f.root, "manifest", "native.json"), join(cacheRoot, "native", NATIVE_TAG, "native.json"))
  }
  const roots: ReadonlyArray<readonly [string, string]> = [["cache", cacheRoot], ["state", f.state], ["project", f.project], ["package", packageRoot]]
  const dirs = ["home", "xdg-data", "xdg-cache", "xdg-config", "xdg-state", "tmp"]
  for (const dir of dirs) mkdirSync(join(f.root, dir), { recursive: true })
  const runHost = async (steps: readonly Step[], harness: HarnessOptions = {}): Promise<ProbeOutput> => {
    const configFile = join(f.root, "tmp", `host-${randomUUID()}.json`)
    writeFileSync(configFile, JSON.stringify({
      entry: join(packageRoot, "dist", "index.js"),
      directory: f.project,
      options: { access: harness.access ?? "all", stateRoot: f.state },
      database: join(f.root, "xdg-data", "opencode.db"),
      ...(harness.crash === undefined ? {} : { crash: harness.crash }),
      steps,
    }))
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      HOME: join(f.root, "home"),
      OPENCODE_TEST_HOME: join(f.root, "home"),
      XDG_DATA_HOME: join(f.root, "xdg-data"),
      XDG_CACHE_HOME: join(f.root, "xdg-cache"),
      XDG_CONFIG_HOME: join(f.root, "xdg-config"),
      XDG_STATE_HOME: join(f.root, "xdg-state"),
      TMPDIR: join(f.root, "tmp"),
      SYNTHETIC_RELEASE_URL: server.local,
      ...(harness.path === undefined ? {} : { PATH: `${harness.path}:${process.env["PATH"] ?? ""}` }),
    }
    for (const key of ["OPENCODE_CONFIG", "OPENCODE_CONFIG_DIR", "OPENCODE_CONFIG_CONTENT"]) delete env[key]
    let stdout: string
    try {
      ({ stdout } = await runProbe(process.execPath, [probe, configFile], { cwd: f.project, env, timeout: 180_000, maxBuffer: 4 * 1024 * 1024 }))
    } catch (error) {
      const failure = error as { stderr?: string; stdout?: string; message: string; signal?: string | null }
      if (harness.expectCrash === true && failure.signal === "SIGKILL") return { results: {}, prompts: [], crashed: true }
      throw new Error(`host probe failed: ${failure.stderr || failure.stdout || failure.message}`)
    }
    if (harness.expectCrash === true) throw new Error("host probe completed instead of being interrupted")
    const output = JSON.parse(stdout) as ProbeOutput
    if (output.failure !== undefined) throw new Error(`host probe failed: ${output.failure}`)
    return output
  }
  const journalRow = (planId: string) => {
    const database = new DatabaseSync(join(f.root, "xdg-data", "opencode", "plugin-data", "utilities", "execution.sqlite"), { readOnly: true })
    try {
      return database.prepare("SELECT state, dispatched, failure_json FROM executions WHERE plan_id = ?").get(planId) as { state?: string; dispatched?: number; failure_json?: string | null } | undefined
    } finally {
      database.close()
    }
  }
  return { f, server, packageRoot, cacheRoot, roots, runHost, journalRow, recorded: () => f.recorded() }
}

const requestTotal = (server: { readonly requests: ReadonlyMap<string, number> }) => [...server.requests.values()].reduce((total, count) => total + count, 0)

describe("issue #94 through the actual packed server entry on the embedded OpenCode host", () => {
  test("declining valid native_install and speech_install plans downloads and writes nothing", async () => {
    const env = await environment({ cached: false })
    const before = effects(env.roots)
    const phase = await env.runHost([
      { key: "planNative", method: "plan_native_install", input: {} },
      { key: "planSpeech", method: "plan_speech_install", input: {} },
      { key: "declineNative", method: "native_install", planFrom: "planNative", ask: "deny" },
      { key: "declineSpeech", method: "speech_install", planFrom: "planSpeech", ask: "deny" },
    ], { access: "ask-changes" })

    const native = phase.results["planNative"]
    expect(native?.ok).toBe(true)
    expect(typeof native?.value?.planId).toBe("string")
    expect(native?.value?.method).toBe("native_install")
    expect(native?.value?.output).toEqual({ platform: target, modules: ["time-keep", "weather-signal"] })
    const speech = phase.results["planSpeech"]
    expect(speech?.ok).toBe(true)
    expect(typeof speech?.value?.planId).toBe("string")
    expect(speech?.value?.method).toBe("speech_install")
    expect(speech?.value?.output?.platform).toBe(target)
    expect(speech?.value?.output?.assets).toHaveLength(5)

    expect(phase.results["declineNative"]?.ok).toBe(false)
    expect(phase.results["declineSpeech"]?.ok).toBe(false)
    expect(phase.prompts.map(entry => `${entry.action}:${entry.decision}`)).toEqual([
      "utilities.native_install:deny",
      "utilities.speech_install:deny",
    ])
    expect(effects(env.roots)).toEqual(before)
    expect(requestTotal(env.server)).toBe(0)
    expect(await env.recorded()).toEqual([])
  }, 300_000)

  test("accepted synthetic installs replay as one installation each across a restart", async () => {
    const env = await environment({ cached: false })
    const first = await env.runHost([
      { key: "planNative", method: "plan_native_install", input: {} },
      { key: "installNative", method: "native_install", planFrom: "planNative" },
      { key: "planSpeech", method: "plan_speech_install", input: {} },
      { key: "installSpeech", method: "speech_install", planFrom: "planSpeech" },
    ])
    expect(first.results["planNative"]?.ok).toBe(true)
    expect(first.results["installNative"]?.ok).toBe(true)
    expect(first.results["planSpeech"]?.ok).toBe(true)
    expect(first.results["installSpeech"]?.ok).toBe(true)
    const nativeAnswer = first.results["installNative"]?.value?.output
    const speechAnswer = first.results["installSpeech"]?.value?.output
    expect(nativeAnswer.downloaded.map((entry: { name: string }) => entry.name)).toEqual(["time-keep", "weather-signal"])
    expect(nativeAnswer.downloaded.every((entry: { bytes: number }) => entry.bytes > 0)).toBe(true)
    expect(nativeAnswer.cacheDirectory).toBe(env.cacheRoot)
    expect(env.server.requests.get("native.json")).toBe(1)
    expect(env.server.requests.get(`time-keep-${target}.gz`)).toBe(1)
    expect(env.server.requests.get(`weather-signal-${target}.gz`)).toBe(1)
    for (const module of ["time-keep", "weather-signal"]) {
      expect(existsSync(join(env.cacheRoot, "native", NATIVE_TAG, module, target, module))).toBe(true)
    }
    expect(speechAnswer.downloaded.map((entry: { name: string }) => entry.name)).toEqual([`utilities-speech-${target}`, "ggml-tiny-q5_1.bin", "kitten_tts_nano_v0_8.onnx", "voices.npz", "config.json"])
    expect(speechAnswer.downloaded.every((entry: { bytes: number }) => entry.bytes > 0)).toBe(true)
    expect(requestTotal(env.server)).toBe(8)
    for (const name of speechAnswer.downloaded.map((entry: { name: string }) => entry.name)) expect(env.server.requests.get(name)).toBe(1)
    const installEffects = effects(env.roots)

    const restarted = await env.runHost([
      { key: "replayNative", method: "native_install", input: { planId: first.results["planNative"]?.value?.planId } },
      { key: "replaySpeech", method: "speech_install", input: { planId: first.results["planSpeech"]?.value?.planId } },
      { key: "freshNativePlan", method: "plan_native_install", input: {} },
      { key: "freshNative", method: "native_install", planFrom: "freshNativePlan" },
    ])
    expect(restarted.results["replayNative"]?.ok).toBe(true)
    expect(restarted.results["replaySpeech"]?.ok).toBe(true)
    expect(restarted.results["replayNative"]?.value).toEqual(first.results["installNative"]?.value)
    expect(restarted.results["replaySpeech"]?.value).toEqual(first.results["installSpeech"]?.value)
    expect(restarted.results["freshNative"]?.value?.output).toEqual({ downloaded: [], bytes: 0, cacheDirectory: env.cacheRoot })
    expect(effects(env.roots)).toEqual(installEffects)
    expect(requestTotal(env.server)).toBe(8)
  }, 300_000)

  test("an interruption after a synthetic effect leaves one destination and an uncertain journal across restart", async () => {
    const env = await environment({ cached: false })
    const nativePlan = await env.runHost([{ key: "plan", method: "plan_native_install", input: {} }])
    expect(nativePlan.results["plan"]?.ok).toBe(true)
    const nativePlanId = nativePlan.results["plan"]?.value?.planId as string
    const timeKeepPath = join(env.cacheRoot, "native", NATIVE_TAG, "time-keep", target, "time-keep")
    const weatherPath = join(env.cacheRoot, "native", NATIVE_TAG, "weather-signal", target, "weather-signal")
    const nativeCrash = await env.runHost([
      { key: "install", method: "native_install", input: { planId: nativePlanId } },
    ], { crash: { on: "rename", path: timeKeepPath }, expectCrash: true })
    expect(nativeCrash.crashed).toBe(true)
    expect(existsSync(timeKeepPath)).toBe(true)
    expect(lstatSync(timeKeepPath).mode & 0o111).not.toBe(0)
    expect(existsSync(weatherPath)).toBe(false)
    expect(env.server.requests.get("native.json")).toBe(1)
    expect(env.server.requests.get(`time-keep-${target}.gz`)).toBe(1)
    expect(env.server.requests.get(`weather-signal-${target}.gz`)).toBeUndefined()
    expect(env.journalRow(nativePlanId)).toMatchObject({ state: "executing", dispatched: 1 })

    const nativeRestart = await env.runHost([
      { key: "replay", method: "native_install", input: { planId: nativePlanId } },
      { key: "planFresh", method: "plan_native_install", input: {} },
      { key: "installFresh", method: "native_install", planFrom: "planFresh" },
    ])
    expect(nativeRestart.results["replay"]?.ok).toBe(false)
    expect(nativeRestart.results["replay"]?.code).toBe("PLAN_USED")
    expect(nativeRestart.results["replay"]?.message).toMatch(/uncertain/iu)
    expect(nativeRestart.results["installFresh"]?.ok).toBe(true)
    expect(nativeRestart.results["installFresh"]?.value?.output?.downloaded?.map((entry: { name: string }) => entry.name)).toEqual(["weather-signal"])
    expect(existsSync(timeKeepPath)).toBe(true)
    expect(existsSync(weatherPath)).toBe(true)
    expect(lstatSync(timeKeepPath).mode & 0o111).not.toBe(0)
    expect(lstatSync(weatherPath).mode & 0o111).not.toBe(0)
    expect(env.server.requests.get("native.json")).toBe(1)
    expect(env.server.requests.get(`time-keep-${target}.gz`)).toBe(1)
    expect(env.server.requests.get(`weather-signal-${target}.gz`)).toBe(1)
    expect(env.journalRow(nativePlanId)).toMatchObject({ state: "uncertain", dispatched: 1 })

    const speechPlan = await env.runHost([{ key: "plan", method: "plan_speech_install", input: {} }])
    expect(speechPlan.results["plan"]?.ok).toBe(true)
    const speechPlanId = speechPlan.results["plan"]?.value?.planId as string
    const speechCrash = await env.runHost([
      { key: "install", method: "speech_install", input: { planId: speechPlanId } },
    ], { crash: { on: "rename", under: env.cacheRoot }, expectCrash: true })
    expect(speechCrash.crashed).toBe(true)
    const engineName = `utilities-speech-${target}`
    const remainingSpeech = ["ggml-tiny-q5_1.bin", "kitten_tts_nano_v0_8.onnx", "voices.npz", "config.json"]
    expect(env.server.requests.get(engineName)).toBe(1)
    for (const name of remainingSpeech) expect(env.server.requests.get(name)).toBeUndefined()
    expect(env.journalRow(speechPlanId)).toMatchObject({ state: "executing", dispatched: 1 })

    const speechRestart = await env.runHost([
      { key: "replay", method: "speech_install", input: { planId: speechPlanId } },
      { key: "planFresh", method: "plan_speech_install", input: {} },
      { key: "installFresh", method: "speech_install", planFrom: "planFresh" },
      { key: "planOutput", method: "plan_speech_synthesize", input: { text: "interrupted", path: "example-out.wav" } },
    ])
    expect(speechRestart.results["replay"]?.ok).toBe(false)
    expect(speechRestart.results["replay"]?.code).toBe("PLAN_USED")
    expect(speechRestart.results["replay"]?.message).toMatch(/uncertain/iu)
    expect(speechRestart.results["installFresh"]?.ok).toBe(true)
    expect(speechRestart.results["installFresh"]?.value?.output?.downloaded?.map((entry: { name: string }) => entry.name)).toEqual(remainingSpeech)
    expect(env.server.requests.get(engineName)).toBe(1)
    for (const name of remainingSpeech) expect(env.server.requests.get(name)).toBe(1)
    expect(env.journalRow(speechPlanId)).toMatchObject({ state: "uncertain", dispatched: 1 })
    const assetEffects = Object.keys(effects(env.roots))
    for (const name of [engineName, ...remainingSpeech]) {
      expect(assetEffects.filter(key => key.startsWith("cache:") && key.endsWith(`/${name}`)), name).toHaveLength(1)
    }
    expect(speechRestart.results["planOutput"]?.ok).toBe(true)
    const outputPlanId = speechRestart.results["planOutput"]?.value?.planId as string
    const destination = join(env.f.project, "example-out.wav")
    const outputCrash = await env.runHost([
      { key: "synthesize", method: "speech_synthesize", input: { planId: outputPlanId } },
    ], { crash: { on: "writeFile", path: destination }, expectCrash: true })
    expect(outputCrash.crashed).toBe(true)
    expect(readdirSync(env.f.project)).toEqual(["example-out.wav"])
    const bytes = statSync(destination).size
    expect(bytes).toBeGreaterThan(44)
    expect(env.journalRow(outputPlanId)).toMatchObject({ state: "executing", dispatched: 1 })
    expect(await env.recorded()).toHaveLength(1)
    const outputEffects = effects(env.roots)

    const outputRestart = await env.runHost([
      { key: "replay", method: "speech_synthesize", input: { planId: outputPlanId } },
      { key: "retryPlan", method: "plan_speech_synthesize", input: { text: "again", path: "example-out.wav" } },
      { key: "duplicate", method: "speech_synthesize", planFrom: "retryPlan" },
    ])
    expect(outputRestart.results["replay"]?.ok).toBe(false)
    expect(outputRestart.results["replay"]?.code).toBe("PLAN_USED")
    expect(outputRestart.results["replay"]?.message).toMatch(/uncertain/iu)
    expect(outputRestart.results["duplicate"]?.ok).toBe(false)
    expect(outputRestart.results["duplicate"]?.message).toContain("OUTPUT_EXISTS")
    expect(readdirSync(env.f.project)).toEqual(["example-out.wav"])
    expect(statSync(destination).size).toBe(bytes)
    expect(effects(env.roots)).toEqual(outputEffects)
    expect(await env.recorded()).toHaveLength(1)
    expect(env.journalRow(outputPlanId)).toMatchObject({ state: "uncertain", dispatched: 1 })
  }, 480_000)

  test("a timer is a stored deadline, never an alert or countdown, and its set plan replays once across restart", async () => {
    const env = await environment({ cached: true })
    const setAction = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")).capabilities.actions.find((action: { id: string }) => action.id === "utilities.timer.set")
    expect(setAction.effects).toEqual(["local"])
    expect(setAction.reversible).toBe(false)
    expect(setAction.description).toContain("never alert")
    const timeSkill = readFileSync(join(repo, "skills", "utilities-time", "SKILL.md"), "utf8")
    expect(timeSkill).toContain("never alert on their own")
    expect(timeSkill).toContain("not a live countdown")
    expect(timeSkill).toContain("Relative durations such as \"5 minutes\" are not a deadline and are refused")

    const first = await env.runHost([
      { key: "relative", method: "plan_timer_set", input: { name: "example-relative", deadline: "5 minutes" } },
      { key: "planSet", method: "plan_timer_set", input: { name: "example-timer", deadline: "2027-01-01T00:00:00Z", description: "a stored deadline", tags: ["work"] } },
      { key: "set", method: "timer_set", planFrom: "planSet" },
      { key: "check", method: "timer_check", input: { limit: 20 } },
    ])
    expect(first.results["relative"]?.ok).toBe(false)
    expect(first.results["relative"]?.message).toContain("INPUT_INVALID")
    expect(first.results["planSet"]?.ok).toBe(true)
    expect(first.results["set"]?.ok).toBe(true)
    const committed = first.results["set"]?.value?.output
    expect(committed).toMatchObject({ name: "example-timer", tags: ["work"], status: "pending" })
    expect(committed).not.toHaveProperty("countdown")
    expect(committed).not.toHaveProperty("alerts")
    expect(first.results["check"]?.ok).toBe(true)
    expect(first.results["check"]?.value).toMatchObject({ count: 0, timers: [] })
    const calls = await env.recorded()
    expect(calls).toHaveLength(3)
    expect(calls.every(call => call.program === "time-keep")).toBe(true)
    expect(calls.filter(call => call.argv.slice(3, 5).join(" ") === "timer set")).toHaveLength(1)
    expect(calls.find(call => call.argv.slice(3, 5).join(" ") === "timer set")?.argv.slice(-3)).toEqual(["--", "example-timer", "2027-01-01T00:00:00Z"])
    expect(calls.some(call => /remind|notify|alert|play|afplay|aplay|ffplay|paplay|cron|schedul/iu.test(call.argv.join(" ")))).toBe(false)
    const setEffects = effects(env.roots)

    const restarted = await env.runHost([
      { key: "replay", method: "timer_set", input: { planId: first.results["planSet"]?.value?.planId } },
      { key: "list", method: "timer_list", input: {} },
    ])
    expect(restarted.results["replay"]?.ok).toBe(true)
    expect(restarted.results["replay"]?.value).toEqual(first.results["set"]?.value)
    expect(restarted.results["list"]?.value).toMatchObject({ count: 1, timers: [{ name: "example-timer" }] })
    expect(effects(env.roots)).toEqual(setEffects)
    const afterRestartCalls = await env.recorded()
    expect(afterRestartCalls).toHaveLength(4)
    expect(afterRestartCalls.filter(call => call.argv.slice(3, 5).join(" ") === "timer set")).toHaveLength(1)
  }, 300_000)

  test("timer deletion is classified, previewed and reported as irreversible, with its delete plan replaying once across restart", async () => {
    const env = await environment({ cached: true })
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

    const first = await env.runHost([
      { key: "planSet", method: "plan_timer_set", input: { name: "example-delete", deadline: "2027-01-01T00:00:00Z", tags: ["a", "b"] } },
      { key: "set", method: "timer_set", planFrom: "planSet" },
      { key: "planDelete", method: "plan_timer_delete", input: { name: "example-delete" } },
      { key: "delete", method: "timer_delete", planFrom: "planDelete" },
      { key: "get", method: "timer_get", input: { name: "example-delete" } },
    ])
    expect(first.results["planDelete"]?.ok).toBe(true)
    expect(first.results["planDelete"]?.value?.output).toEqual({ name: "example-delete" })
    expect(first.results["planDelete"]?.value?.changes?.join(" ")).toMatch(/permanent|irreversible|cannot be undone/iu)
    expect(first.results["delete"]?.ok).toBe(true)
    expect(first.results["delete"]?.value?.output).toEqual({ name: "example-delete", deleted: true, deleted_tags: 2 })
    expect(first.results["get"]?.ok).toBe(false)
    expect(first.results["get"]?.message).toContain("TIMER_NOT_FOUND")
    const deleteEffects = effects(env.roots)
    const callsAfterDelete = (await env.recorded()).length

    const replayPhase = await env.runHost([
      { key: "replay", method: "timer_delete", input: { planId: first.results["planDelete"]?.value?.planId } },
      { key: "get", method: "timer_get", input: { name: "example-delete" } },
    ])
    expect(replayPhase.results["replay"]?.ok).toBe(true)
    expect(replayPhase.results["replay"]?.value).toEqual(first.results["delete"]?.value)
    expect(replayPhase.results["get"]?.ok).toBe(false)
    expect(replayPhase.results["get"]?.message).toContain("TIMER_NOT_FOUND")
    expect(effects(env.roots)).toEqual(deleteEffects)
    const afterReplayCalls = await env.recorded()
    expect(afterReplayCalls).toHaveLength(callsAfterDelete + 1)
    expect(afterReplayCalls.filter(call => call.argv.slice(3, 5).join(" ") === "timer delete")).toHaveLength(1)

    // Recovery is only a new, explicit write from values the user still knows; nothing restores the deleted record.
    const recreatePhase = await env.runHost([
      { key: "plan", method: "plan_timer_set", input: { name: "example-delete", deadline: "2027-02-01T00:00:00Z", description: "recreated", tags: [] } },
      { key: "set", method: "timer_set", planFrom: "plan" },
      { key: "get", method: "timer_get", input: { name: "example-delete" } },
    ])
    expect(recreatePhase.results["get"]?.ok).toBe(true)
    expect(recreatePhase.results["get"]?.value).toMatchObject({ name: "example-delete", deadline_utc: "2027-02-01T00:00:00Z", description: "recreated", tags: [] })
  }, 360_000)

  test("speech synthesizes exactly one requested file, never plays it, and replays once across restart", async () => {
    const env = await environment({ cached: true })
    const manifest = JSON.parse(readFileSync(join(repo, "package.json"), "utf8")) as { capabilities: { actions: Array<{ id: string; description: string; input: { properties: Record<string, unknown>; additionalProperties: boolean }; output: unknown }> } }
    const action = manifest.capabilities.actions.find(entry => entry.id === "utilities.speech.synthesize")
    expect(Object.keys(action?.input.properties ?? {}).sort()).toEqual(["path", "text", "voice"])
    expect(action?.input.additionalProperties).toBe(false)
    expect(action?.description).toContain("never plays")
    expect(readFileSync(join(repo, "skills", "utilities-speech", "SKILL.md"), "utf8")).toContain("never play audio")

    // Stand-ins named like common players are present on PATH, so a playback attempt would be counted, not silent.
    const bin = join(env.f.root, "fake-bin")
    mkdirSync(bin, { recursive: true })
    const played = join(env.f.root, "played.txt")
    for (const name of ["afplay", "aplay", "ffplay", "paplay"]) {
      writeFileSync(join(bin, name), `#!${process.execPath}\nrequire('node:fs').appendFileSync(${JSON.stringify(played)}, '${name}\\n')\n`, { mode: 0o755 })
    }

    const before = effects(env.roots)
    const first = await env.runHost([
      { key: "plan", method: "plan_speech_synthesize", input: { text: "example hello", path: "example-out.wav" } },
      { key: "synthesize", method: "speech_synthesize", planFrom: "plan" },
    ], { path: bin })
    expect(first.results["plan"]?.ok).toBe(true)
    expect(first.results["plan"]?.value?.output).toMatchObject({ text: "example hello", voice: "Luna", path: "example-out.wav" })
    expect(first.results["synthesize"]?.ok).toBe(true)
    const answer = first.results["synthesize"]?.value?.output
    expect(answer["path"]).toBe(join(env.f.project, "example-out.wav"))
    expect(answer["bytes"]).toBeGreaterThan(44)
    expect(answer).not.toHaveProperty("played")
    expect(readdirSync(env.f.project)).toEqual(["example-out.wav"])
    expect(statSync(join(env.f.project, "example-out.wav")).size).toBe(answer["bytes"])
    expect(existsSync(played)).toBe(false)
    const speechEffects = effects(env.roots)
    expect(Object.keys(speechEffects).some(key => key === "project:example-out.wav")).toBe(true)
    expect(Object.keys(effects([["project", env.f.project]])).filter(key => key.startsWith("project:example-out"))).toHaveLength(1)
    const calls = await env.recorded()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.program).toBe(`utilities-speech-${target}`)
    expect(calls[0]?.request?.operation).toBe("synthesize")
    expect(calls[0]?.argv.join(" ")).not.toMatch(/\bplay\b|afplay|aplay|ffplay|paplay/u)
    expect(effects(env.roots)).not.toEqual(before)

    const restarted = await env.runHost([
      { key: "replay", method: "speech_synthesize", input: { planId: first.results["plan"]?.value?.planId } },
      { key: "retryPlan", method: "plan_speech_synthesize", input: { text: "again", path: "example-out.wav" } },
      { key: "duplicate", method: "speech_synthesize", planFrom: "retryPlan" },
    ], { path: bin })
    expect(restarted.results["replay"]?.ok).toBe(true)
    expect(restarted.results["replay"]?.value).toEqual(first.results["synthesize"]?.value)
    expect(restarted.results["duplicate"]?.ok).toBe(false)
    expect(restarted.results["duplicate"]?.message).toContain("OUTPUT_EXISTS")
    expect(effects(env.roots)).toEqual(speechEffects)
    expect(await env.recorded()).toHaveLength(1)
    expect(readdirSync(env.f.project)).toEqual(["example-out.wav"])
    expect(existsSync(played)).toBe(false)
  }, 300_000)
})
