// Scoped Utilities #236 proof. Every test packs this repository, byte-checks the packed dist/index.js against the
// committed bundle, loads that packed entry through the pinned plugin-contract 0.8.3 trusted host callback, and drives
// only disposable synthetic programs, synthetic local release files and a synthetic session source. No real program,
// real timer, system timer, real session database, microphone, speaker, speech engine, model, network service, release
// or account is touched. The evidence is local packed-entry proof, not generic plugin-kit conformance or release
// qualification.
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, relative, sep } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { fileURLToPath } from "node:url"
import { afterAll, beforeAll, describe, expect, test } from "vitest"
import { manifest, version } from "../../src/manifest.js"
import { wav } from "../fixtures.js"
import {
  FIXTURE_REFERENCE,
  SYNTHETIC_EXISTING_TIMER_NAME,
  SYNTHETIC_NATIVE_MANIFEST,
  SYNTHETIC_NOW_MS,
  SYNTHETIC_PROGRAMS,
  SYNTHETIC_PROJECT_ID,
  SYNTHETIC_RELEASE_URLS,
  SYNTHETIC_SPEECH_MANIFEST,
  SYNTHETIC_SPEECH_OUTPUT,
  SYNTHETIC_SPEECH_PATH,
  SYNTHETIC_TAG,
  SYNTHETIC_TARGET,
  SYNTHETIC_TIMER_NAME,
  SYNTHETIC_TIMERS,
  SYNTHETIC_WAV_SHA256,
  createFixture,
  syntheticNativeRelease,
  syntheticSpeechAssets,
  syntheticSpeechRelease,
} from "./synthetic-fixture.js"

const repo = fileURLToPath(new URL("../..", import.meta.url))
const childScript = fileURLToPath(new URL("../support/utilities-236-host.mjs", import.meta.url))
const COMMITTED_DIST_SHA256 = "9779ea21899c50885f3102ba5aa66004e8308e15de2b687a00acf0371836f859"
const TIMER_NOW = "2026-12-06T12:00:00Z"

type Json = Record<string, any>
interface ChildResult {
  readonly ok: boolean
  readonly code?: string
  readonly message?: string
  readonly value?: any
}
interface ChildOutput {
  readonly ok: boolean
  readonly failure: string | null
  readonly results: Readonly<Record<string, ChildResult>>
  readonly tools: readonly string[]
  readonly rpcMethods: readonly string[]
  readonly rpcRegistrations: readonly { readonly id: string; readonly methods: readonly string[]; readonly events: readonly string[] }[]
  readonly namespaces: readonly { readonly name: string; readonly description: string }[]
  readonly skills: readonly string[]
  readonly networkAttempts: readonly { readonly method: string; readonly url: string }[]
  readonly agentPermissions: readonly unknown[]
}
interface TraceEvent extends Json {
  readonly kind: string
}
interface Step {
  readonly id: string
  readonly door?: "rpc" | "tool"
  readonly codemode?: boolean
  readonly method: string
  readonly sessionID?: string
  readonly input?: Json
  readonly planFrom?: string
  readonly inputExtra?: Json
  readonly ask?: "approve" | "deny"
  readonly rules?: readonly unknown[] | null
  readonly skipPermission?: boolean
  /** Whether the commit's plan still contributes its changes to the permission metadata input. */
  readonly planActive?: boolean
}
interface Scratch {
  readonly root: string
  readonly project: string
  readonly state: string
  readonly xdgData: string
  readonly xdgCache: string
  readonly cacheRoot: string
  readonly tracePath: string
  readonly journalPath: string
}
interface SessionConfig {
  readonly corpusPath?: string
  readonly finalCursorFile?: string
  readonly resumeCursorFile?: string
  readonly pageSize?: number
  readonly owner?: { readonly project: string; readonly directory: string }
}
interface SandboxState {
  timers: Record<string, unknown>
  speechFiles: Record<string, unknown>
  cacheNative: Record<string, unknown>
  cacheSpeech: Record<string, unknown>
}

let packRoot = ""
let packageDir = ""
let packedEntry = ""
let releaseRoot = ""
let globalReleaseFiles: Record<string, string> = {}

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex")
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
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function readTrace(path: string): TraceEvent[] {
  return readFileSync(path, "utf8").split("\n").filter((line) => line !== "").map((line) => JSON.parse(line) as TraceEvent)
}

function createScratch(): Scratch {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "utilities-236-")))
  const dirs = ["home", "tmp", "xdg-data", "xdg-cache", "xdg-config", "xdg-state", "project"]
  for (const dir of dirs) mkdirSync(join(root, dir), { recursive: true })
  const state = join(root, "state")
  mkdirSync(state, { recursive: true, mode: 0o700 })
  chmodSync(state, 0o700)
  mkdirSync(join(state, "sibling"), { recursive: true, mode: 0o700 })
  mkdirSync(join(state, "jobs"), { recursive: true, mode: 0o700 })
  writeFileSync(join(state, "sibling", "keeper.bin"), Buffer.from("synthetic state sibling\n"), { mode: 0o600 })
  mkdirSync(join(root, "xdg-cache", "sibling"), { recursive: true, mode: 0o700 })
  writeFileSync(join(root, "xdg-cache", "sibling", "keeper.bin"), Buffer.from("synthetic cache sibling\n"), { mode: 0o600 })
  mkdirSync(join(root, "xdg-data", "opencode"), { recursive: true, mode: 0o700 })
  writeFileSync(join(root, "xdg-data", "opencode", "keeper.bin"), Buffer.from("synthetic opencode data sibling\n"), { mode: 0o600 })
  mkdirSync(join(root, "xdg-data", "sibling"), { recursive: true, mode: 0o700 })
  writeFileSync(join(root, "xdg-data", "sibling", "keeper.bin"), Buffer.from("synthetic data sibling\n"), { mode: 0o600 })
  writeFileSync(join(root, "project", "notes.txt"), "synthetic project note\n")
  const tracePath = join(root, "trace.jsonl")
  writeFileSync(tracePath, "")
  return {
    root,
    project: join(root, "project"),
    state,
    xdgData: join(root, "xdg-data"),
    xdgCache: join(root, "xdg-cache"),
    cacheRoot: join(root, "xdg-cache", "utilities"),
    tracePath,
    journalPath: join(root, "execution.sqlite"),
  }
}

function childEnvironment(scratch: Scratch): NodeJS.ProcessEnv {
  return {
    PATH: "/usr/local/bin:/usr/bin:/bin",
    HOME: join(scratch.root, "home"),
    TMPDIR: join(scratch.root, "tmp"),
    TMP: join(scratch.root, "tmp"),
    TEMP: join(scratch.root, "tmp"),
    XDG_DATA_HOME: scratch.xdgData,
    XDG_CACHE_HOME: scratch.xdgCache,
    XDG_CONFIG_HOME: join(scratch.root, "xdg-config"),
    XDG_STATE_HOME: join(scratch.root, "xdg-state"),
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    npm_config_offline: "true",
    OPENCODE_DISABLE_MODELS_FETCH: "1",
  }
}

function pluginOptions(scratch: Scratch): Json {
  return {
    access: "ask-changes",
    stateRoot: scratch.state,
    sessionsDatabasePath: join(scratch.xdgData, "opencode", "opencode.db"),
  }
}

function stateTreeConfig(scratch: Scratch) {
  return {
    stateTrees: {
      state: scratch.state,
      project: scratch.project,
      cache: join(scratch.root, "xdg-cache"),
      home: join(scratch.root, "home"),
      tmp: join(scratch.root, "tmp"),
      xdgConfig: join(scratch.root, "xdg-config"),
      xdgState: join(scratch.root, "xdg-state"),
      xdgData: scratch.xdgData,
    },
    // Only the pinned plugin-contract telemetry spool subtree is excluded; every other OpenCode data file is checked.
    stateTreeSkip: { xdgData: ["opencode/plugin-data"] },
  }
}

function writeChildConfig(
  scratch: Scratch,
  label: string,
  steps: readonly Step[],
  sessions?: SessionConfig,
  crash?: Json,
): { readonly configPath: string; readonly outputPath: string } {
  const configPath = join(scratch.root, `${label}.config.json`)
  const outputPath = join(scratch.root, `${label}.output.json`)
  writeFileSync(
    configPath,
    `${JSON.stringify({
      entry: packedEntry,
      journalPath: scratch.journalPath,
      tracePath: scratch.tracePath,
      outputPath,
      options: pluginOptions(scratch),
      location: { projectId: SYNTHETIC_PROJECT_ID, directory: scratch.project, projectDirectory: scratch.project },
      now: SYNTHETIC_NOW_MS,
      releaseFiles: globalReleaseFiles,
      ...stateTreeConfig(scratch),
      sessions: sessions ?? {
        corpusPath: join(scratch.root, "sessions.json"),
        finalCursorFile: join(scratch.root, "final-cursor.txt"),
        pageSize: 1,
        owner: { project: SYNTHETIC_PROJECT_ID, directory: scratch.project },
      },
      ...(crash === undefined ? {} : { crash }),
      steps,
    }, null, 2)}\n`,
  )
  return { configPath, outputPath }
}

function runChild(scratch: Scratch, label: string, steps: readonly Step[], sessions?: SessionConfig): ChildOutput {
  const { configPath, outputPath } = writeChildConfig(scratch, label, steps, sessions)
  const child = spawnSync(process.execPath, [childScript, configPath], {
    cwd: scratch.project,
    env: childEnvironment(scratch),
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 10 * 1024 * 1024,
  })
  if (child.error !== undefined) throw child.error
  if (child.status !== 0) {
    const output = existsSync(outputPath) ? readFileSync(outputPath, "utf8") : ""
    throw new Error(`${label} child exited ${String(child.status)}: ${child.stderr || child.stdout} ${output.slice(0, 2000)}`)
  }
  const output = JSON.parse(readFileSync(outputPath, "utf8")) as ChildOutput
  expect(output.ok, `${label} setup failure ${String(output.failure)}`).toBe(true)
  expect(output.failure, `${label} setup failure`).toBeNull()
  assertCompleteRegistrations(output, label)
  return output
}

const DECLARED_METHODS = Object.keys(manifest.methods).sort()
function assertCompleteRegistrations(output: ChildOutput, label: string): void {
  expect(output.tools, `${label} every declared tool registered`).toEqual(DECLARED_METHODS)
  expect(output.rpcMethods, `${label} every declared RPC method registered`).toEqual(DECLARED_METHODS)
  expect(output.rpcRegistrations.map((entry) => ({
    id: entry.id,
    methods: [...entry.methods].sort(),
    events: [...entry.events].sort(),
  })), `${label} complete RPC registration set`).toEqual([
    { id: "utilities", methods: DECLARED_METHODS, events: ["changed"] },
  ])
  expect(output.namespaces, `${label} namespace registration`).toEqual([
    { name: "utilities", description: manifest.plugin.summary },
  ])
}

function runChildCrash(scratch: Scratch, label: string, steps: readonly Step[], crash: Json, sessions?: SessionConfig): void {
  const { configPath } = writeChildConfig(scratch, label, steps, sessions, crash)
  const child = spawnSync(process.execPath, [childScript, configPath], {
    cwd: scratch.project,
    env: childEnvironment(scratch),
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 10 * 1024 * 1024,
  })
  if (child.error !== undefined) throw child.error
  expect(child.signal, `${label} crashed with SIGKILL`).toBe("SIGKILL")
  expect(child.status, `${label} status after SIGKILL`).toBeNull()
}

function writeReleaseFiles() {
  releaseRoot = realpathSync(mkdtempSync(join(tmpdir(), "utilities-236-release-")))
  const write = (rel: string, content: Buffer) => {
    const path = join(releaseRoot, rel)
    mkdirSync(join(path, ".."), { recursive: true })
    writeFileSync(path, content)
    return path
  }
  const native = syntheticNativeRelease()
  const speech = syntheticSpeechRelease()
  const files: Record<string, string> = {}
  for (const [rel, file] of native.files) {
    const path = write(rel, file.content)
    const url = `${"https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download"}/${rel}`
    files[url] = path
  }
  for (const [rel, file] of speech.files) {
    const path = write(rel, file.content)
    files[`https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/${rel}`] = path
  }
  expect(Object.keys(files).map((url) => SYNTHETIC_RELEASE_URLS.nativeManifest === url || Object.values(SYNTHETIC_RELEASE_URLS.nativeFiles).includes(url) || Object.values(SYNTHETIC_RELEASE_URLS.speechFiles).includes(url)).every(Boolean)).toBe(true)
  globalReleaseFiles = files
}

function timerStoreFile(scratch: Scratch): string {
  const scope = createHash("sha256").update(JSON.stringify([SYNTHETIC_PROJECT_ID])).digest("hex")
  return join(scratch.state, "projects", scope, "timers", "timers.json")
}

function seedTimers(scratch: Scratch, timers: readonly unknown[]) {
  const file = timerStoreFile(scratch)
  mkdirSync(join(file, ".."), { recursive: true, mode: 0o700 })
  chmodSync(join(file, ".."), 0o700)
  writeFileSync(file, JSON.stringify(timers))
}

function preloadNative(scratch: Scratch) {
  const root = join(scratch.cacheRoot, "native", SYNTHETIC_TAG)
  mkdirSync(root, { recursive: true, mode: 0o700 })
  writeFileSync(join(root, "native.json"), `${JSON.stringify(SYNTHETIC_NATIVE_MANIFEST)}\n`, { mode: 0o600 })
  for (const module of ["time-keep", "weather-signal"] as const) {
    const directory = join(root, module, SYNTHETIC_TARGET)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const path = join(directory, module)
    writeFileSync(path, SYNTHETIC_PROGRAMS[module])
    chmodSync(path, 0o755)
  }
}

function preloadSpeech(scratch: Scratch) {
  for (const asset of syntheticSpeechAssets()) {
    const directory = join(scratch.cacheRoot, asset.sha256)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const path = join(directory, asset.name)
    writeFileSync(path, asset.content)
    chmodSync(path, asset.mode)
  }
}

function captureTimers(scratch: Scratch): Record<string, unknown> {
  const file = timerStoreFile(scratch)
  if (!existsSync(file)) return {}
  const list = JSON.parse(readFileSync(file, "utf8")) as Array<{ name: string }>
  const names = list.map((timer) => timer.name)
  if (new Set(names).size !== names.length) throw new Error(`duplicate timer names in the store: ${names.join(", ")}`)
  return Object.fromEntries(list.map((timer) => [timer.name, timer]))
}

function wavMetadata(bytes: Buffer) {
  if (bytes.length < 44 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WAVE") {
    throw new Error("not a synthetic WAV")
  }
  let offset = 12
  let rate = 0
  let channels = 0
  let dataBytes = 0
  while (offset + 8 <= bytes.length) {
    const type = bytes.toString("ascii", offset, offset + 4)
    const size = bytes.readUInt32LE(offset + 4)
    const start = offset + 8
    if (type === "fmt ") {
      channels = bytes.readUInt16LE(start + 2)
      rate = bytes.readUInt32LE(start + 4)
    } else if (type === "data") dataBytes = size
    offset = start + size + (size % 2)
  }
  return {
    bytes: bytes.length,
    sha256: sha256(bytes),
    durationMs: Math.round((dataBytes / (channels * 2) / rate) * 1000),
    sampleRateHz: rate,
    channels,
  }
}

function captureSpeechFiles(project: string): Record<string, unknown> {
  const files: Record<string, unknown> = {}
  if (!existsSync(project)) return files
  for (const name of readdirSync(project).sort()) {
    if (!name.toLowerCase().endsWith(".wav")) continue
    files[name] = wavMetadata(readFileSync(join(project, name)))
  }
  return files
}

function captureCache(scratch: Scratch) {
  const native: Record<string, unknown> = {}
  const speech: Record<string, unknown> = {}
  if (!existsSync(scratch.cacheRoot)) return { native, speech }
  const walk = (directory: string) => {
    for (const name of readdirSync(directory).sort()) {
      const path = join(directory, name)
      const info = lstatSync(path)
      if (info.isDirectory()) {
        walk(path)
        continue
      }
      const rel = relative(scratch.cacheRoot, path).split(sep).join("/")
      const entry = { bytes: info.size, sha256: sha256(readFileSync(path)), mode: info.mode & 0o777 }
      if (rel.startsWith("native/")) native[rel] = entry
      else speech[rel] = entry
    }
  }
  walk(scratch.cacheRoot)
  return { native, speech }
}

function captureState(scratch: Scratch): SandboxState {
  const cache = captureCache(scratch)
  return {
    timers: captureTimers(scratch),
    speechFiles: captureSpeechFiles(scratch.project),
    cacheNative: cache.native,
    cacheSpeech: cache.speech,
  }
}

function snapshotTree(root: string, skip: readonly string[] = []): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (!existsSync(root)) return out
  const visit = (relative: string) => {
    if (skip.some((prefix) => relative === prefix || relative.startsWith(`${prefix}/`))) return
    const path = relative === "" ? root : join(root, relative)
    const info = lstatSync(path)
    const key = relative === "" ? "." : relative
    const common = { mode: info.mode & 0o777, ino: info.ino, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs }
    if (info.isSymbolicLink()) {
      out[key] = { type: "l", ...common }
      return
    }
    if (info.isDirectory()) {
      out[key] = { type: "d", mode: common.mode }
      for (const name of readdirSync(path).sort()) visit(relative === "" ? name : `${relative}/${name}`)
      return
    }
    if (info.isFile()) {
      const bytes = readFileSync(path)
      out[key] = { type: "f", ...common, bytes: bytes.length, sha256: sha256(bytes) }
      return
    }
    out[key] = { type: "other", ...common }
  }
  visit("")
  return out
}

function captureFullTrees(scratch: Scratch): Record<string, Record<string, unknown>> {
  const config = stateTreeConfig(scratch)
  return Object.fromEntries(
    Object.entries(config.stateTrees).map(([name, root]) => [
      name,
      snapshotTree(root, (config.stateTreeSkip as Record<string, readonly string[]>)[name] ?? []),
    ]),
  )
}

function treeAt(events: readonly TraceEvent[], stepId: string): Record<string, Record<string, unknown>> {
  const event = events.find((candidate) => candidate.kind === "tree" && candidate["step"] === stepId)
  if (event === undefined) throw new Error(`no full state tree snapshot for step ${stepId}`)
  return event["tree"] as Record<string, Record<string, unknown>>
}

function assertTreeRootsEqual(actual: Record<string, unknown>, expected: Record<string, unknown>, roots: readonly string[], label: string): void {
  for (const root of roots) expect(canonical(actual[root]), `${label} ${root} tree`).toBe(canonical(expected[root]))
}

function changedTreeKeys(before: Record<string, unknown>, after: Record<string, unknown>): string[] {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])]
    .filter((key) => canonical(before[key]) !== canonical(after[key]))
    .sort()
}

function assertExactProjectKeys(tree: Record<string, unknown>, expectedKeys: readonly string[], label: string): void {
  expect(Object.keys(tree).sort(), `${label} exact workspace tree keys`).toEqual([".", ...expectedKeys].sort())
}

function assertCacheInstallTransition(
  scratch: Scratch,
  beforeTree: Record<string, unknown>,
  afterTree: Record<string, unknown>,
  expectedAfter: Json,
  label: string,
): void {
  const prefix = relative(scratch.xdgCache, scratch.cacheRoot).split(sep).join("/")
  const files = Object.entries(expectedAfter).map(([rel, entry]) => ({ key: `${prefix}/${rel}`, entry: entry as Json }))
  const directories = new Set<string>()
  for (const { key } of files) {
    const parts = key.split("/")
    for (let index = 1; index < parts.length; index += 1) directories.add(parts.slice(0, index).join("/"))
  }
  expect(changedTreeKeys(beforeTree, afterTree), `${label} exact cache tree added keys`).toEqual(
    [...files.map((file) => file.key), ...directories].sort(),
  )
  for (const key of Object.keys(beforeTree)) {
    expect(canonical(afterTree[key]), `${label} existing cache entry ${key} unchanged`).toBe(canonical(beforeTree[key]))
  }
  for (const directory of directories) {
    expect(afterTree[directory], `${label} cache directory ${directory}`).toEqual({ type: "d", mode: 0o700 })
  }
  for (const { key, entry } of files) {
    expect(afterTree[key], `${label} cache file ${key}`).toMatchObject({
      type: "f",
      mode: entry["mode"],
      bytes: entry["bytes"],
      sha256: entry["sha256"],
    })
  }
}

function journalRow(scratch: Scratch, planId: string) {
  const database = new DatabaseSync(scratch.journalPath, { readOnly: true })
  try {
    return database.prepare("SELECT state, dispatched, failure_json FROM executions WHERE plan_id = ?").get(planId) as
      | { state?: string; dispatched?: number; failure_json?: string | null }
      | undefined
  } finally {
    database.close()
  }
}

function assertLostResponse(
  scratch: Scratch,
  planId: string,
  method: string,
  expected: {
    readonly spawns: number
    readonly fetches: number
    readonly orderedKinds: readonly string[]
    readonly verify: (crashEvents: readonly TraceEvent[]) => void
  },
  crashEvents: readonly TraceEvent[],
  restartResult: ChildResult,
  restartEvents: readonly TraceEvent[],
  restartStepId: string,
  label: string,
) {
  expect(crashEvents.filter((event) => event.kind === "result")).toEqual([])
  const requests = crashEvents.filter((event) => event.kind === "request")
  expect(requests).toHaveLength(1)
  expect(requests[0]).toEqual({
    kind: "request",
    step: "commit",
    door: "rpc",
    method,
    sessionID: "ses_fixture_1",
    input: { planId },
    planFrom: null,
    codemode: null,
    ask: "approve",
    rules: null,
  })
  const permissions = crashEvents.filter((event) => event.kind === "permission")
  expect(permissions).toHaveLength(1)
  const permission = permissions[0]!
  const permissionStep: Step = { id: "commit", door: "rpc", method, input: { planId }, ask: "approve", planActive: true }
  expect(permission, `${label} exact complete permission record and input`).toEqual(
    expectedPermissionEvent(permissionStep, {}, { commit: "approve" }),
  )
  const requestIndex = crashEvents.indexOf(requests[0]!)
  const permissionIndex = crashEvents.indexOf(permission)
  const firstEffectIndex = crashEvents.findIndex((event) => event.kind === "spawn" || event.kind === "fetch")
  expect(permissionIndex, `${label} permission follows request`).toBeGreaterThan(requestIndex)
  expect(firstEffectIndex, `${label} first dispatch follows approval`).toBeGreaterThan(permissionIndex)
  expect(crashEvents.map((event) => event.kind), `${label} full ordered crash event kinds`).toEqual(["tree", ...expected.orderedKinds])
  expect(crashEvents[0], `${label} initial tree before request`).toMatchObject({ kind: "tree", step: null })
  expect(crashEvents.filter((event) => event.kind === "spawn")).toHaveLength(expected.spawns)
  expect(crashEvents.filter((event) => event.kind === "fetch")).toHaveLength(expected.fetches)
  expected.verify(crashEvents)
  const refusal = expectFailure(restartResult, "PLAN_USED", `${label} lost-response replay`)
  expect(refusal.message).toMatch(/uncertain|already in flight or failed after starting|dispatch outcome/iu)
  assertAttemptBoundary(restartEvents, { [restartStepId]: 0 }, `${label} restart`)
  assertNoCommands(restartEvents, [restartStepId], `${label} restart`)
  assertOrderedTrace(
    restartEvents,
    [{ id: restartStepId, door: "rpc", method, input: { planId }, ask: "approve", skipPermission: true }],
    {},
    `${label} restart`,
  )
  assertStepsLeaveTreesUnchanged(restartEvents, [restartStepId], `${label} restart`)
  const recovered = journalRow(scratch, planId)
  expect(recovered?.state, `${label} journal after recovery`).toBe("uncertain")
  expect(recovered?.dispatched, `${label} journal dispatch count after recovery`).toBe(1)
  expect(recovered?.failure_json).toContain("PLAN_INVALID")
}

function assertStepsLeaveTreesUnchanged(events: readonly TraceEvent[], stepIds: readonly string[], label: string): void {
  const trees = events.filter((event) => event.kind === "tree")
  const expected = new Set(stepIds)
  const seen = new Set<string>()
  let previous: unknown
  for (const event of trees) {
    const step = event["step"]
    if (step === null) {
      previous = event["tree"]
      continue
    }
    if (typeof step === "string" && expected.has(step)) {
      expect(canonical(event["tree"]), `${label} step ${step} full state tree unchanged`).toBe(canonical(previous))
      seen.add(step)
    }
    previous = event["tree"]
  }
  for (const step of stepIds) expect(seen.has(step), `${label} has tree for step ${step}`).toBe(true)
}

function sourceRows(scratch: Scratch) {
  const row = (id: string, title: string, created: number, updated: number, extra: Json = {}) => ({
    id,
    title,
    projectID: SYNTHETIC_PROJECT_ID,
    agent: "build",
    model: { id: "fixture-model", providerID: "synthetic" },
    cost: 0.0123,
    tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } },
    outcome: "succeeded",
    time: { created, updated },
    location: { directory: scratch.project },
    ...extra,
  })
  return [
    row("ses_fixture_1", "Fixture session one", SYNTHETIC_NOW_MS - 300_000, SYNTHETIC_NOW_MS - 120_000),
    row("ses_fixture_2", "Fixture session two", SYNTHETIC_NOW_MS - 240_000, SYNTHETIC_NOW_MS - 60_000, {
      parentID: "ses_fixture_1",
      cost: 0.0456,
      tokens: { input: 200, output: 80, reasoning: 10, cache: { read: 20, write: 4 } },
    }),
  ]
}

function writeCorpus(scratch: Scratch, rows: readonly unknown[]) {
  writeFileSync(
    join(scratch.root, "sessions.json"),
    `${JSON.stringify({ owner: { project: SYNTHETIC_PROJECT_ID, directory: scratch.project }, rows })}\n`,
  )
}

function expectedResources(method: string): readonly string[] {
  const operations = manifest.methods[method as keyof typeof manifest.methods]?.operations ?? []
  return operations.length === 0 ? ["default:*"] : operations.map((operation) => `default:${operation}`)
}

function expectedRequestInput(step: Step, planIds: Readonly<Record<string, string>> = {}): Json {
  return step.planFrom === undefined ? clone(step.input ?? {}) : { planId: planIds[step.planFrom]!, ...clone(step.inputExtra ?? {}) }
}

function expectedRequests(steps: readonly Step[], planIds: Readonly<Record<string, string>> = {}): Json[] {
  return steps.map((step) => ({
    kind: "request",
    step: step.id,
    door: step.door === "rpc" ? "rpc" : step.codemode === true ? "codemode" : "tool",
    method: step.method,
    sessionID: step.sessionID ?? "ses_fixture_1",
    input: expectedRequestInput(step, planIds),
    planFrom: step.planFrom ?? null,
    codemode: step.door === "rpc" ? null : step.codemode === true,
    ask: step.ask ?? null,
    rules: step.rules ?? null,
  }))
}

function assertExactRequests(events: readonly TraceEvent[], steps: readonly Step[], planIds: Readonly<Record<string, string>> = {}, label = "trace"): void {
  expect(canonical(events.filter((event) => event.kind === "request")), `${label} full ordered requests`).toBe(canonical(expectedRequests(steps, planIds)))
}

const PERMISSION_SENSITIVE = /secret|token|password|credential/iu
const PERMISSION_INVISIBLE = /[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]+/gu
const PERMISSION_PROTOTYPE = new Set(["__proto__", "constructor", "prototype"])
const PERMISSION_DESTINATION = new Set([
  "to", "cc", "bcc", "recipient", "recipients", "email", "emails", "address", "phone", "user", "users",
  "attendees", "guests", "audience", "people", "channel", "chat", "conversation", "thread", "team", "space",
  "workspace", "project", "owner", "org", "organization", "repo", "repository", "branch", "ref", "url", "urls",
  "uri", "link", "permalink", "host", "domain", "domains", "site", "endpoint", "machine", "path", "paths", "file",
  "files", "filename", "folder", "dir", "directory", "dest", "destination", "target", "account", "id", "ids",
])
const PLAN_FOR_COMMIT: Readonly<Record<string, string>> = {
  timer_set: "plan_timer_set",
  timer_delete: "plan_timer_delete",
  speech_synthesize: "plan_speech_synthesize",
  native_install: "plan_native_install",
  speech_install: "plan_speech_install",
}
function replacePermissionControls(value: string): string {
  let out = ""
  for (const character of value) {
    const code = character.codePointAt(0)!
    out += code <= 0x1f || code === 0x7f ? " " : character
  }
  return out
}
function safePermissionKey(key: string): string {
  return replacePermissionControls(key.replace(PERMISSION_INVISIBLE, "")).slice(0, 64)
}
function permissionDestinationKey(cleanKey: string): boolean {
  const words = cleanKey.replace(/([a-z0-9])([A-Z])/gu, "$1_$2").replace(/([A-Z]+)([A-Z][a-z])/gu, "$1_$2").toLowerCase().split(/[^a-z0-9]+/u).filter(Boolean)
  const last = words[words.length - 1]
  if (last === undefined) return false
  if (PERMISSION_DESTINATION.has(last)) return true
  if ((last === "name" || last === "names") && words.length >= 2) {
    const previous = words[words.length - 2]
    return previous !== undefined && PERMISSION_DESTINATION.has(previous)
  }
  return false
}
function permissionOrderEntries(entries: readonly [string, unknown][]): { raw: string; clean: string; value: unknown }[] {
  const accounts: { raw: string; clean: string; value: unknown }[] = []
  const primary: { raw: string; clean: string; value: unknown }[] = []
  const secondary: { raw: string; clean: string; value: unknown }[] = []
  for (const [raw, value] of entries) {
    if (PERMISSION_PROTOTYPE.has(raw) || value === undefined) continue
    const clean = safePermissionKey(raw)
    if (PERMISSION_PROTOTYPE.has(clean)) continue
    const entry = { raw, clean, value }
    if (clean === "account") accounts.push(entry)
    else if (clean !== "" && permissionDestinationKey(clean)) primary.push(entry)
    else secondary.push(entry)
  }
  return [...accounts, ...primary, ...secondary]
}
function freePermissionSlot(target: Json, base: string): string {
  if (!Object.hasOwn(target, base)) return base
  let index = 2
  while (Object.hasOwn(target, `${base} (${index})`)) index += 1
  return `${base} (${index})`
}
function permissionText(value: string): string {
  return replacePermissionControls(value.replace(PERMISSION_INVISIBLE, "")).replace(/\s+/gu, " ").trim()
}
function sanitizePermissionNested(value: unknown, depth = 0): unknown {
  if (typeof value === "string") return permissionText(value)
  if (typeof value === "number") return Number.isFinite(value) ? value : "[redacted]"
  if (typeof value === "boolean" || value === null) return value
  if (depth >= 3) return "[bounded]"
  if (Array.isArray(value)) {
    const kept = value.slice(0, 4).map((item) => sanitizePermissionNested(item, depth + 1))
    if (value.length > 4) kept.push(`\u2026 and ${value.length - 4} more`)
    return kept
  }
  if (typeof value === "object" && value !== null) {
    const out: Json = {}
    let count = 0
    let omitted = 0
    for (const { clean, value: held } of permissionOrderEntries(Object.entries(value as Json))) {
      if (clean === "") continue
      if (count >= 6) {
        omitted += 1
        continue
      }
      const slot = freePermissionSlot(out, clean)
      out[slot] = PERMISSION_SENSITIVE.test(clean) ? "[redacted]" : sanitizePermissionNested(held, depth + 1)
      count += 1
    }
    if (omitted > 0) out["more"] = `and ${omitted} more`
    return out
  }
  return "[unbounded]"
}
function permissionValueSummary(value: unknown): unknown {
  const safe = sanitizePermissionNested(value)
  if (typeof safe === "string" || typeof safe === "number" || typeof safe === "boolean" || safe === null) return safe
  return JSON.stringify(safe)
}
function expectedPermissionMetadata(step: Step, input: Json): Json {
  const summary: Json = { account: "default" }
  for (const { clean, value } of permissionOrderEntries(Object.entries(input).filter(([key]) => key !== "account"))) {
    const key = clean === "" ? "field" : clean
    const slot = freePermissionSlot(summary, key)
    summary[slot] = clean === "" || PERMISSION_SENSITIVE.test(clean) ? "[redacted]" : permissionValueSummary(value)
  }
  const planSummary = step.planFrom !== undefined || step.planActive === true
  if (planSummary && step.planActive !== false) {
    const planMethod = PLAN_FOR_COMMIT[step.method]
    if (planMethod === undefined) throw new Error(`no plan method for ${step.method}`)
    const plan = (FIXTURE_REFERENCE.answers["plans"] as Json)[planMethod] as Json
    const changes = plan["changes"]
    if (Array.isArray(changes) && changes.length > 0) {
      summary["changes"] = JSON.stringify(changes.map((change) => permissionText(String(change))))
    } else if (plan["output"] !== undefined) {
      summary["output"] = permissionValueSummary(plan["output"])
    }
  }
  return manifest.methods[step.method as keyof typeof manifest.methods]!.class === "read"
    ? { input: summary }
    : { required: true, input: summary }
}
function expectedPermissionEvent(step: Step, planIds: Readonly<Record<string, string>>, decisions: Readonly<Record<string, string>>): Json {
  const input = expectedRequestInput(step, planIds)
  const mutating = manifest.methods[step.method as keyof typeof manifest.methods]!.class !== "read"
  const source = step.door === "rpc"
    ? { type: "tool", messageID: "msg_utilities_236_rpc", id: expect.stringMatching(/^rpc:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u) }
    : { type: "tool", messageID: `msg_${step.id}`, id: `call_${step.id}` }
  return {
    kind: "permission",
    step: step.id,
    action: `utilities.${step.method}`,
    resources: [...expectedResources(step.method)],
    sessionID: step.sessionID ?? "ses_fixture_1",
    agent: "build",
    save: step.door !== "rpc" && !mutating ? ["default:*"] : null,
    source,
    metadata: expectedPermissionMetadata(step, input),
    verdict: mutating ? "ask" : "allow",
    decision: decisions[step.id] ?? step.ask ?? "allow",
  }
}
function permissionSummaries(events: readonly TraceEvent[]) {
  return events
    .filter((event) => event.kind === "permission")
    .map((event) => ({
      kind: event.kind,
      step: event["step"],
      action: event["action"],
      resources: event["resources"],
      sessionID: event["sessionID"],
      agent: event["agent"],
      save: event["save"],
      source: event["source"],
      metadata: event["metadata"],
      verdict: event["verdict"],
      decision: event["decision"],
    }))
}

function assertFreshPermissions(
  events: readonly TraceEvent[],
  steps: readonly Step[],
  decisions: Readonly<Record<string, string>>,
  label = "trace",
  planIds: Readonly<Record<string, string>> = {},
): void {
  const expected = steps.filter((step) => step.skipPermission !== true).map((step) => expectedPermissionEvent(step, planIds, decisions))
  expect(permissionSummaries(events), `${label} fresh complete permission records and inputs`).toEqual(expected)
}

function assertOrderedTrace(
  events: readonly TraceEvent[],
  steps: readonly Step[],
  effects: Readonly<Record<string, readonly string[]>>,
  label = "trace",
): void {
  const expected: { kind: string; step: string | null }[] = [{ kind: "tree", step: null }]
  for (const step of steps) {
    expected.push({ kind: "request", step: step.id })
    if (step.skipPermission !== true) expected.push({ kind: "permission", step: step.id })
    for (const kind of effects[step.id] ?? []) expected.push({ kind, step: step.id })
    expected.push({ kind: "result", step: step.id }, { kind: "tree", step: step.id })
  }
  let active: string | null = null
  const actual = events.map((event) => {
    if (event.kind === "request") {
      active = String(event["step"])
      return { kind: event.kind, step: active }
    }
    if (event.kind === "result") {
      const step = String(event["step"])
      active = null
      return { kind: event.kind, step }
    }
    if (event.kind === "permission" || event.kind === "tree" || event.kind === "sourceList") {
      return { kind: event.kind, step: event["step"] as string | null }
    }
    return { kind: event.kind, step: active }
  })
  expect(actual, `${label} complete ordered operation trace including trees`).toEqual(expected)
}

function stepSlices(events: readonly TraceEvent[]): Map<string, TraceEvent[]> {
  const slices = new Map<string, TraceEvent[]>()
  for (let index = 0; index < events.length; index += 1) {
    const event = events[index]!
    if (event.kind !== "request") continue
    const step = String(event["step"])
    const resultIndex = events.findIndex((candidate, at) => at > index && candidate.kind === "result" && candidate["step"] === step)
    if (resultIndex < 0) throw new Error(`no result for step ${step}`)
    slices.set(step, events.slice(index + 1, resultIndex))
  }
  return slices
}

function assertAttemptBoundary(
  events: readonly TraceEvent[],
  expectedAttempts: Readonly<Record<string, number>>,
  label = "trace",
): void {
  const slices = stepSlices(events)
  for (const [step, slice] of slices) {
    const attempts = slice.filter((event) => event.kind === "spawn" || event.kind === "fetch")
    const expected = expectedAttempts[step] ?? 0
    expect(attempts.length, `${label} ${step} attempt count`).toBe(expected)
    if (expected > 0) {
      const firstAttempt = slice.findIndex((event) => event.kind === "spawn" || event.kind === "fetch")
      const approval = slice.findIndex(
        (event) => event.kind === "permission" && event["step"] === step && (event["decision"] === "approve" || event["decision"] === "allow"),
      )
      expect(approval, `${label} ${step} has fresh permission before dispatch`).toBeGreaterThanOrEqual(0)
      expect(approval, `${label} ${step} approval precedes dispatch`).toBeLessThan(firstAttempt)
    }
  }
  const total = Object.values(expectedAttempts).reduce((sum, count) => sum + count, 0)
  expect(events.filter((event) => event.kind === "spawn" || event.kind === "fetch").length, `${label} total attempts`).toBe(total)
}

function expectSuccess(result: ChildResult | undefined, label: string): any {
  expect(result, `${label} result exists`).toBeDefined()
  expect(result!.ok, `${label} succeeded: ${String(result!.message)}`).toBe(true)
  return result!.value
}

function expectFailure(result: ChildResult | undefined, code: string, label: string): ChildResult {
  expect(result, `${label} result exists`).toBeDefined()
  expect(result!.ok, `${label} was refused`).toBe(false)
  expect(result!.code, `${label} refusal code (${String(result!.message)})`).toBe(code)
  return result!
}

function expectPlan(result: ChildResult | undefined, key: string): string {
  const value = expectSuccess(result, key)
  expect(typeof value.planId, `${key} planId`).toBe("string")
  expect(value.planId.length, `${key} non-empty planId`).toBeGreaterThan(0)
  const { planId, ...rest } = value
  expect(rest, `${key} complete plan answer`).toEqual((FIXTURE_REFERENCE.answers["plans"] as Json)[key])
  return planId as string
}

function assertEffectMatchesFixture(observed: unknown, method: string, label = method): void {
  expect(canonical(observed), `${label} observed effect matches fixture`).toBe(
    canonical((FIXTURE_REFERENCE.expectedEffects as Json)[method]),
  )
}

const TIMER_COLUMNS = [
  { key: "name", label: "Name" },
  { key: "deadline_utc", label: "Deadline (UTC)" },
  { key: "original_deadline", label: "Original deadline" },
  { key: "timezone", label: "Time zone" },
  { key: "status", label: "Status" },
  { key: "overdue", label: "Overdue" },
  { key: "remaining", label: "Remaining" },
  { key: "tags", label: "Tags" },
  { key: "description", label: "Description" },
  { key: "created_at_utc", label: "Created (UTC)" },
  { key: "updated_at_utc", label: "Updated (UTC)" },
]
const SESSION_COLUMNS = [
  { key: "id", label: "Session ID" },
  { key: "title", label: "Title" },
  { key: "parent", label: "Parent" },
  { key: "project", label: "Project" },
  { key: "agent", label: "Agent" },
  { key: "model", label: "Model" },
  { key: "outcome", label: "Outcome" },
  { key: "cost", label: "Cost (USD)" },
  { key: "tokens_input", label: "Input tokens" },
  { key: "tokens_output", label: "Output tokens" },
  { key: "tokens_reasoning", label: "Reasoning tokens" },
  { key: "tokens_cache_read", label: "Cache read tokens" },
  { key: "tokens_cache_write", label: "Cache write tokens" },
  { key: "created", label: "Created (epoch ms)" },
  { key: "updated", label: "Updated (epoch ms)" },
  { key: "archived", label: "Archived" },
  { key: "directory", label: "Directory" },
]

function timerSnapshotRow(timer: Json) {
  return {
    name: timer.name,
    deadline_utc: timer.deadline_utc,
    original_deadline: timer.original_deadline,
    timezone: timer.timezone,
    status: timer.status,
    overdue: timer.overdue,
    remaining: timer.remaining,
    tags: Array.isArray(timer.tags) ? timer.tags.join(", ") : "",
    description: timer.description ?? null,
    created_at_utc: timer.created_at_utc,
    updated_at_utc: timer.updated_at_utc,
  }
}

/** Derive one physical effect from the actual step attempts and independent before/after sandbox state. */
function observeEffect(
  events: readonly TraceEvent[],
  stepId: string,
  before: SandboxState,
  after: SandboxState,
): Json {
  const slice = stepSlices(events).get(stepId)
  if (slice === undefined) throw new Error(`step ${stepId} has no trace slice`)
  const permission = slice.find((event) => event.kind === "permission" && event["step"] === stepId && (event["decision"] === "approve" || event["decision"] === "allow"))
  if (permission === undefined) throw new Error(`step ${stepId} had no allowing permission`)
  const resources = permission["resources"] as readonly string[]
  const account = typeof resources[0] === "string" ? resources[0].split(":")[0] : undefined
  if (account === undefined || account === "") throw new Error("permission named no account")
  const spawns = slice.filter((event) => event.kind === "spawn")
  const fetches = slice.filter((event) => event.kind === "fetch")
  const timerChanged = canonical(before.timers) !== canonical(after.timers)
  const speechChanged = canonical(before.speechFiles) !== canonical(after.speechFiles)
  const nativeChanged = canonical(before.cacheNative) !== canonical(after.cacheNative)
  const speechCacheChanged = canonical(before.cacheSpeech) !== canonical(after.cacheSpeech)
  const changed = [timerChanged, speechChanged, nativeChanged, speechCacheChanged].filter(Boolean).length
  if (changed !== 1) throw new Error(`expected one changed sandbox area, got ${changed}`)
  if (timerChanged) {
    const mutation = spawns
      .filter((event) => event["program"] === "time-keep")
      .map((event) => ({ event, cmd: (event["args"] as readonly string[]).filter((arg) => !arg.startsWith("--")) }))
      .find(({ cmd }) => cmd[0] === "timer" && (cmd[1] === "set" || cmd[1] === "delete"))
    if (mutation === undefined) throw new Error("timer state changed without a mutating time-keep spawn")
    const { cmd } = mutation
    const target = cmd[2]
    if (typeof target !== "string" || target === "") throw new Error("time-keep command named no timer target")
    const beforeTimer = before.timers[target]
    const afterTimer = after.timers[target]
    return {
      operation: `time-keep.timer.${cmd[1]}`,
      account,
      target,
      state: {
        path: ["timers"],
        identity: { name: target },
        ...(beforeTimer === undefined ? {} : { before: beforeTimer }),
        ...(afterTimer === undefined ? {} : { after: afterTimer }),
      },
    }
  }
  if (speechChanged) {
    const spawn = spawns.find((event) => typeof event["program"] === "string" && String(event["program"]).startsWith("utilities-speech-"))
    if (spawn === undefined) throw new Error("speech output changed without a speech engine spawn")
    const stdinEvent = slice.find((event) => event.kind === "stdin" && event["program"] === spawn["program"])
    if (stdinEvent === undefined) throw new Error("speech engine spawn had no stdin payload")
    const request = JSON.parse(String(stdinEvent["data"])) as Json
    const operation = String(request["operation"])
    if (operation !== "synthesize") throw new Error(`unexpected speech operation ${operation}`)
    const changedFiles = [...new Set([...Object.keys(before.speechFiles), ...Object.keys(after.speechFiles)])].filter(
      (name) => canonical(before.speechFiles[name]) !== canonical(after.speechFiles[name]),
    )
    if (changedFiles.length !== 1) throw new Error(`expected one changed speech file, got ${changedFiles.length}`)
    const target = changedFiles[0]!
    const beforeFile = before.speechFiles[target]
    const afterFile = after.speechFiles[target]
    if (afterFile === undefined) throw new Error("speech output was removed")
    const voice = typeof request["payload"]?.["voice"] === "string" ? request["payload"]["voice"] : "Luna"
    return {
      operation: `utilities-speech.${operation}`,
      account,
      target,
      state: {
        path: ["speechFiles", target],
        ...(beforeFile === undefined ? {} : { before: beforeFile }),
        after: { ...(afterFile as Json), voice },
      },
    }
  }
  if (nativeChanged) {
    if (fetches.length === 0) throw new Error("native cache changed without release fetch attempts")
    return {
      operation: "native.cache.install",
      account,
      target: "native",
      state: { path: ["cache", "native"], before: before.cacheNative, after: after.cacheNative },
    }
  }
  if (speechCacheChanged) {
    if (fetches.length === 0) throw new Error("speech cache changed without release fetch attempts")
    return {
      operation: "speech.cache.install",
      account,
      target: "speech",
      state: { path: ["cache", "speech"], before: before.cacheSpeech, after: after.cacheSpeech },
    }
  }
  throw new Error(`step ${stepId} left the sandbox unchanged`)
}

function expectSiblingsUnchanged(before: SandboxState, after: SandboxState, changed: keyof SandboxState): void {
  for (const key of ["timers", "speechFiles", "cacheNative", "cacheSpeech"] as const) {
    if (key === changed) continue
    expect(canonical(after[key]), `${key} sibling isolation`).toBe(canonical(before[key]))
  }
}

function stepSpawns(events: readonly TraceEvent[], stepId: string): TraceEvent[] {
  return stepSlices(events).get(stepId)!.filter((event) => event.kind === "spawn")
}

function stepStdin(events: readonly TraceEvent[], stepId: string): TraceEvent[] {
  return stepSlices(events).get(stepId)!.filter((event) => event.kind === "stdin")
}

function stepFetches(events: readonly TraceEvent[], stepId: string): TraceEvent[] {
  return stepSlices(events).get(stepId)!.filter((event) => event.kind === "fetch")
}

function expectedFetch(url: string) {
  return {
    kind: "fetch",
    method: "GET",
    url,
    headers: {},
    body: null,
    json: null,
    redirect: "follow",
    signal: "present",
  } as const
}

function expectedScrubEnv(cwd: string, xdgCacheHome = join(cwd, "cache")) {
  return {
    HOME: cwd,
    XDG_CONFIG_HOME: join(cwd, "config"),
    XDG_CACHE_HOME: xdgCacheHome,
    XDG_DATA_HOME: join(cwd, "data"),
    TMPDIR: cwd,
    LANG: "C.UTF-8",
    LC_ALL: "C.UTF-8",
    TZ: "UTC",
    TIME_KEEP_TZ: "UTC",
    RUST_LOG: "off",
    PATH: "",
  }
}

function assertCommandTrace(
  events: readonly TraceEvent[],
  stepId: string,
  program: string,
  expectedArgs: (cwd: string) => readonly string[],
  stateRoot: string,
  envFor?: (cwd: string) => Record<string, string>,
  expectedStdin: string | ((data: string, cwd: string) => void) = "",
  expectedCommand?: string,
) {
  const spawns = stepSpawns(events, stepId)
  expect(spawns, `${stepId} spawn count`).toHaveLength(1)
  const spawn = spawns[0]!
  expect(spawn["program"]).toBe(program)
  if (expectedCommand !== undefined) expect(spawn["command"], `${stepId} command path`).toBe(expectedCommand)
  const cwd = String(spawn["cwd"])
  expect(cwd.startsWith(`${stateRoot}/jobs/job-`)).toBe(true)
  expect(cwd).toMatch(/\/jobs\/job-[^/]+$/u)
  expect(spawn["args"]).toEqual(expectedArgs(cwd))
  expect(spawn["env"]).toEqual(envFor === undefined ? expectedScrubEnv(cwd) : envFor(cwd))
  const stdin = stepStdin(events, stepId)
  expect(stdin, `${stepId} stdin count`).toHaveLength(1)
  expect(stdin[0]!["program"]).toBe(program)
  if (typeof expectedStdin === "string") expect(stdin[0]!["data"], `${stepId} exact stdin payload`).toBe(expectedStdin)
  else expectedStdin(String(stdin[0]!["data"]), cwd)
  expect(stepSlices(events).get(stepId)!.filter((event) => event.kind === "spawn" || event.kind === "stdin").map((event) => event.kind)).toEqual(["spawn", "stdin"])
  return { spawn, stdin: stdin[0]! }
}

function assertTimeKeepSpawns(
  events: readonly TraceEvent[],
  stepId: string,
  scratch: Scratch,
  timeKeep: string,
  expectedArgs: readonly ((cwd: string) => readonly string[])[],
  label: string,
): void {
  const spawns = stepSpawns(events, stepId)
  const stdins = stepStdin(events, stepId)
  expect(spawns, `${label} spawn count`).toHaveLength(expectedArgs.length)
  expect(stdins, `${label} stdin events`).toEqual(expectedArgs.map(() => ({ kind: "stdin", program: "time-keep", data: "" })))
  for (let index = 0; index < spawns.length; index += 1) {
    const spawn = spawns[index]!
    const cwd = String(spawn["cwd"])
    expect(Object.keys(spawn).sort(), `${label} spawn ${index} fields`).toEqual(["args", "command", "cwd", "env", "kind", "program"])
    expect(spawn["kind"]).toBe("spawn")
    expect(spawn["command"], `${label} spawn ${index} command`).toBe(timeKeep)
    expect(spawn["program"], `${label} spawn ${index} program`).toBe("time-keep")
    expect(cwd.startsWith(`${scratch.state}/jobs/job-`), `${label} spawn ${index} job destination`).toBe(true)
    expect(cwd).toMatch(/\/jobs\/job-[^/]+$/u)
    expect(spawn["args"], `${label} spawn ${index} args`).toEqual(expectedArgs[index]!(cwd))
    expect(spawn["env"], `${label} spawn ${index} env`).toEqual(expectedScrubEnv(cwd))
  }
  expect(stepSlices(events).get(stepId)!.filter((event) => event.kind === "spawn" || event.kind === "stdin").map((event) => event.kind)).toEqual(
    expectedArgs.flatMap(() => ["spawn", "stdin"]),
  )
}

function assertSpeechStdinPayload(data: string, scratch: Scratch, cwd: string): void {
  const assets = syntheticSpeechAssets()
  const byRole = Object.fromEntries(assets.map((asset) => [asset.role, asset]))
  const payload = JSON.parse(data) as Json
  expect(payload["requestId"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u)
  expect(Object.keys(payload).sort()).toEqual(["cacheRoot", "operation", "payload", "protocolVersion", "requestId"])
  expect(payload["protocolVersion"]).toBe(1)
  expect(payload["operation"]).toBe("synthesize")
  expect(payload["cacheRoot"]).toBe(join(cwd, "speech-cache"))
  expect(payload["payload"]).toEqual({
    text: "Fixture speech.",
    outputPath: join(cwd, "output.wav"),
    modelPath: join(scratch.cacheRoot, byRole["kitten-model"]!.sha256, byRole["kitten-model"]!.name),
    voicesPath: join(scratch.cacheRoot, byRole["kitten-voices"]!.sha256, byRole["kitten-voices"]!.name),
    configPath: join(scratch.cacheRoot, byRole["kitten-config"]!.sha256, byRole["kitten-config"]!.name),
    voice: "Luna",
  })
}

function assertTranscribeStdinPayload(data: string, scratch: Scratch, cwd: string): void {
  const tiny = syntheticSpeechAssets().find((asset) => asset.role === "tiny-q5_1")!
  const payload = JSON.parse(data) as Json
  expect(payload["requestId"]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/u)
  expect(Object.keys(payload).sort()).toEqual(["cacheRoot", "operation", "payload", "protocolVersion", "requestId"])
  expect(payload["protocolVersion"]).toBe(1)
  expect(payload["operation"]).toBe("transcribe")
  expect(payload["cacheRoot"]).toBe(join(cwd, "speech-cache"))
  expect(payload["payload"]).toEqual({
    inputPath: join(cwd, "input.wav"),
    modelPath: join(scratch.cacheRoot, tiny.sha256, tiny.name),
    language: "en",
  })
}

function assertCrashSpawns(
  crashEvents: readonly TraceEvent[],
  scratch: Scratch,
  program: string,
  command: string,
  expectedArgs: readonly ((cwd: string) => readonly string[])[],
  expectedStdin: readonly (string | ((data: string, cwd: string) => void))[],
  label: string,
) {
  const spawns = crashEvents.filter((event) => event.kind === "spawn")
  const stdins = crashEvents.filter((event) => event.kind === "stdin")
  expect(spawns, `${label} spawn count`).toHaveLength(expectedArgs.length)
  expect(stdins, `${label} stdin count`).toHaveLength(expectedArgs.length)
  for (let index = 0; index < expectedArgs.length; index += 1) {
    const spawn = spawns[index]!
    const cwd = String(spawn["cwd"])
    expect(spawn["program"], `${label} spawn ${index} program`).toBe(program)
    expect(spawn["command"], `${label} spawn ${index} command`).toBe(command)
    expect(cwd.startsWith(`${scratch.state}/jobs/job-`), `${label} spawn ${index} job destination`).toBe(true)
    expect(cwd).toMatch(/\/jobs\/job-[^/]+$/u)
    expect(spawn["args"], `${label} spawn ${index} args`).toEqual(expectedArgs[index]!(cwd))
    expect(spawn["env"], `${label} spawn ${index} env`).toEqual(expectedScrubEnv(cwd))
    const stdin = stdins[index]!
    expect(stdin["program"], `${label} stdin ${index} program`).toBe(program)
    const expected = expectedStdin[index]!
    if (typeof expected === "string") expect(stdin["data"], `${label} stdin ${index} payload`).toBe(expected)
    else expected(String(stdin["data"]), cwd)
  }
  return spawns
}

function assertCrashFetches(crashEvents: readonly TraceEvent[], urls: readonly string[], label: string) {
  expect(crashEvents.filter((event) => event.kind === "fetch"), `${label} exact ordered fetches`).toEqual(urls.map((url) => expectedFetch(url)))
}

function assertNoCommands(events: readonly TraceEvent[], stepIds: readonly string[], label: string): void {
  for (const stepId of stepIds) {
    const slice = stepSlices(events).get(stepId)
    if (slice === undefined) throw new Error(`${label} has no step ${stepId}`)
    expect(slice.filter((event) => event.kind === "spawn" || event.kind === "fetch" || event.kind === "stdin"), `${label} step ${stepId} has no dispatch`).toEqual([])
  }
}

function assertSourceChronology(
  events: readonly TraceEvent[],
  expectedSourceCalls: ReadonlyArray<{ step: string; input: Json; resumedCursor: string | null; effectiveCursor: string | null }>,
  label: string,
): void {
  const sourceEvents = events.filter((event) => event.kind === "sourceList")
  expect(sourceEvents, `${label} source call count`).toHaveLength(expectedSourceCalls.length)
  expect(sourceEvents.map((event) => ({
    step: event["step"],
    input: event["input"],
    resumedCursor: event["resumedCursor"],
    effectiveCursor: event["effectiveCursor"],
  })), `${label} complete ordered source calls`).toEqual(expectedSourceCalls)
  for (const event of sourceEvents) {
    const index = events.indexOf(event)
    const before = events.slice(0, index)
    const requestIndex = before.findLastIndex((candidate) => candidate.kind === "request" && candidate["step"] === event["step"])
    const approvalIndex = before.findLastIndex(
      (candidate) => candidate.kind === "permission" && candidate["step"] === event["step"] && (candidate["decision"] === "allow" || candidate["decision"] === "approve"),
    )
    expect(requestIndex, `${label} ${String(event["step"])} source request precedes source call`).toBeGreaterThanOrEqual(0)
    expect(approvalIndex, `${label} ${String(event["step"])} source permission precedes source call`).toBeGreaterThan(requestIndex)
    expect(approvalIndex, `${label} ${String(event["step"])} approval index precedes source call`).toBeLessThan(index)
  }
  const firstSourceIndex = events.findIndex((event) => event.kind === "sourceList")
  expect(firstSourceIndex, `${label} has a source call`).toBeGreaterThanOrEqual(0)
  const firstStep = expectedSourceCalls[0]!.step
  const firstApprovalIndex = events.findIndex((event) => event.kind === "permission" && event["step"] === firstStep && (event["decision"] === "allow" || event["decision"] === "approve"))
  expect(firstApprovalIndex, `${label} first approval exists`).toBeGreaterThanOrEqual(0)
  expect(firstApprovalIndex, `${label} first approval precedes first source call`).toBeLessThan(firstSourceIndex)
}

function assertSessionCursorProof(
  result: ChildResult | undefined,
  sourceCalls: readonly TraceEvent[],
  expectedIds: readonly string[],
  baseRequest: Json,
  owner: string,
  label: string,
): string[] {
  const value = expectSuccess(result, label)
  const rows = Array.isArray(value.rows) ? value.rows : value.data.rows
  expect(rows.map((row: Json) => row.id), `${label} complete page ids`).toEqual([...expectedIds])
  expect(sourceCalls, `${label} source page count`).toHaveLength(expectedIds.length + 1)
  const inputs = sourceCalls.map((event) => event["input"] as Json)
  expect(inputs[0], `${label} first request`).toEqual(baseRequest)
  const tokens = inputs.slice(1).map((input) => input["cursor"])
  expect(tokens.every((token) => typeof token === "string" && token.trim() !== ""), `${label} nonempty cursor tokens`).toBe(true)
  expect(new Set(tokens).size, `${label} distinguishable cursor tokens`).toBe(expectedIds.length)
  expect(tokens.map((token) => JSON.parse(Buffer.from(String(token), "base64url").toString("utf8"))), `${label} decoded cursors`).toEqual(
    expectedIds.map((_, index) => ({ v: 1, owner, offset: index + 1 })),
  )
  for (let index = 1; index < inputs.length; index += 1) {
    expect(inputs[index], `${label} page ${index} input`).toEqual({ ...baseRequest, cursor: tokens[index - 1] })
  }
  return tokens as string[]
}

beforeAll(() => {
  packRoot = realpathSync(mkdtempSync(join(tmpdir(), "utilities-236-pack-")))
  const packed = spawnSync("npm", ["pack", "--ignore-scripts", "--json", "--offline", "--pack-destination", packRoot], {
    cwd: repo,
    env: { ...process.env, npm_config_offline: "true", npm_config_audit: "false", npm_config_fund: "false" },
    encoding: "utf8",
    timeout: 120_000,
    maxBuffer: 10 * 1024 * 1024,
  })
  if (packed.error !== undefined) throw packed.error
  if (packed.status !== 0) throw new Error(`npm pack failed: ${packed.stderr || packed.stdout}`)
  const entries = JSON.parse(packed.stdout) as readonly { readonly filename?: unknown }[]
  const filename = entries[0]?.filename
  if (typeof filename !== "string" || filename === "") throw new Error("npm pack named no tarball")
  const untar = spawnSync("tar", ["-xzf", join(packRoot, filename), "-C", packRoot], { encoding: "utf8", timeout: 30_000 })
  if (untar.status !== 0) throw new Error(`tar extract failed: ${untar.stderr}`)
  packageDir = join(packRoot, "package")
  expect(existsSync(join(packageDir, "node_modules")), "packed package carries no node_modules").toBe(false)
  packedEntry = join(packageDir, "dist", "index.js")
  const committed = readFileSync(join(repo, "dist", "index.js"))
  const packedBytes = readFileSync(packedEntry)
  expect(sha256(committed), "committed dist/index.js hash").toBe(COMMITTED_DIST_SHA256)
  expect(Buffer.compare(packedBytes, committed), "packed entry is byte-equal to committed dist/index.js").toBe(0)
  expect(sha256(packedBytes), "packed entry hash").toBe(COMMITTED_DIST_SHA256)
  rmSync(join(packageDir, "manifest", "native.json"), { force: true })
  expect(existsSync(join(packageDir, "manifest", "native.json"))).toBe(false)
  writeFileSync(join(packageDir, "manifest", "speech-assets.json"), `${JSON.stringify(SYNTHETIC_SPEECH_MANIFEST)}\n`)
  symlinkSync(join(repo, "node_modules"), join(packRoot, "node_modules"), "dir")
  writeReleaseFiles()
})

afterAll(() => {
  if (packRoot !== "") rmSync(packRoot, { recursive: true, force: true })
  if (releaseRoot !== "") rmSync(releaseRoot, { recursive: true, force: true })
  packRoot = ""
  releaseRoot = ""
})

describe("scoped Utilities #236 historical replay-safe gaps", () => {
  test("timer_set: exact plan, declined ask, approved write, refused post-write calls, fresh replay across restart and timer reads", () => {
    const scratch = createScratch()
    try {
      preloadNative(scratch)
      seedTimers(scratch, [SYNTHETIC_TIMERS.existing])
      const fixture = createFixture()
      expect(fixture.plugin).toBe("utilities")
      const planInput = clone(FIXTURE_REFERENCE.inputs["plan_timer_set"]!) as Json
      const steps: Step[] = [
        { id: "bad_plan", door: "rpc", method: "plan_timer_set", input: { ...planInput, account: null }, skipPermission: true },
        { id: "plan", door: "rpc", method: "plan_timer_set", input: planInput },
        { id: "malformed_before", door: "rpc", method: "timer_set", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "deny", door: "rpc", method: "timer_set", planFrom: "plan", ask: "deny" },
        { id: "approve", door: "rpc", method: "timer_set", planFrom: "plan", ask: "approve" },
        { id: "malformed_after", door: "rpc", method: "timer_set", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "replay_deny", door: "rpc", method: "timer_set", planFrom: "plan", ask: "deny", planActive: false },
        { id: "replay_tool", door: "tool", codemode: true, method: "timer_set", planFrom: "plan", ask: "approve", planActive: false },
        { id: "query_get", door: "rpc", method: "timer_get", input: { name: SYNTHETIC_TIMER_NAME } },
        { id: "query_list", door: "rpc", method: "timer_list", input: clone(FIXTURE_REFERENCE.inputs["timer_list"]!) },
        { id: "query_check", door: "rpc", method: "timer_check", input: clone(FIXTURE_REFERENCE.inputs["timer_check"]!) },
        { id: "query_snapshot", door: "rpc", method: "timers_snapshot", input: {} },
        { id: "malformed_get", door: "rpc", method: "timer_get", input: { name: SYNTHETIC_TIMER_NAME, extra: null }, skipPermission: true },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "timer-set", steps)
      assertCompleteRegistrations(output, "timer-set")
      expectFailure(output.results["bad_plan"], "INPUT_INVALID", "malformed plan with explicit null account")
      const planId = expectPlan(output.results["plan"], "plan_timer_set")
      expectFailure(output.results["malformed_before"], "PLAN_INVALID", "malformed commit before write")
      expectFailure(output.results["deny"], "PERMISSION_DENIED", "declined timer_set ask")
      const approved = expectSuccess(output.results["approve"], "approved timer_set")
      expect(approved).toEqual({ output: SYNTHETIC_TIMERS.created, trust: "untrusted" })
      expectFailure(output.results["malformed_after"], "PLAN_INVALID", "malformed commit after write")
      expectFailure(output.results["replay_deny"], "PERMISSION_DENIED", "declined replay after write")
      const replayed = expectSuccess(output.results["replay_tool"], "tool-door replay")
      expect(canonical(replayed)).toBe(canonical(approved))
      expect(canonical(expectSuccess(output.results["query_get"], "timer_get"))).toBe(canonical(SYNTHETIC_TIMERS.created))
      expect(canonical(expectSuccess(output.results["query_list"], "timer_list"))).toBe(canonical({
        tag: "fixture",
        total: 2,
        count: 2,
        nextOffset: null,
        timers: [SYNTHETIC_TIMERS.existing, SYNTHETIC_TIMERS.created],
      }))
      expect(canonical(expectSuccess(output.results["query_check"], "timer_check"))).toBe(canonical({
        generated_at_utc: TIMER_NOW,
        total: 0,
        count: 0,
        timers: [],
        nextOffset: null,
      }))
      const snapshotAsOf = new Date(SYNTHETIC_NOW_MS).toISOString()
      expect(canonical(expectSuccess(output.results["query_snapshot"], "timers_snapshot"))).toBe(canonical({
        asOf: snapshotAsOf,
        data: {
          columns: TIMER_COLUMNS,
          rows: [timerSnapshotRow(SYNTHETIC_TIMERS.existing), timerSnapshotRow(SYNTHETIC_TIMERS.created)],
          asOf: snapshotAsOf,
          rowCount: 2,
          truncated: false,
        },
        trust: "untrusted",
      }))
      expectFailure(output.results["malformed_get"], "INPUT_INVALID", "malformed timer_get with extra argument")

      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, { plan: planId }, "timer_set")
      assertFreshPermissions(events, steps, {
        plan: "allow",
        deny: "deny",
        approve: "approve",
        replay_deny: "deny",
        replay_tool: "approve",
        query_get: "allow",
        query_list: "allow",
        query_check: "allow",
        query_snapshot: "allow",
      }, "timer_set", { plan: planId })
      assertOrderedTrace(events, steps, {
        approve: ["spawn", "stdin", "spawn", "stdin"],
        query_get: ["spawn", "stdin"],
        query_list: ["spawn", "stdin"],
        query_check: ["spawn", "stdin"],
        query_snapshot: ["spawn", "stdin"],
      }, "timer_set")
      assertAttemptBoundary(events, {
        plan: 0,
        deny: 0,
        approve: 2,
        replay_tool: 0,
        query_get: 1,
        query_list: 1,
        query_check: 1,
        query_snapshot: 1,
      }, "timer_set")
      const timeKeep = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "time-keep", SYNTHETIC_TARGET, "time-keep")
      const storeDirectory = join(timerStoreFile(scratch), "..")
      const timerArgs = (cwd: string, tail: readonly string[]) => [
        "--output=json",
        `--config=${join(cwd, "empty.toml")}`,
        `--data-dir=${storeDirectory}`,
        ...tail,
      ]
      assertTimeKeepSpawns(events, "approve", scratch, timeKeep, [
        (cwd) => timerArgs(cwd, ["timer", "list"]),
        (cwd) => timerArgs(cwd, ["timer", "set", "--description=Fixture timer", "--tag=fixture", "--", SYNTHETIC_TIMER_NAME, "2027-01-01T00:00:00Z"]),
      ], "timer_set approve")
      assertCommandTrace(events, "query_get", "time-keep", (cwd) => timerArgs(cwd, ["timer", "get", "--", SYNTHETIC_TIMER_NAME]), scratch.state, undefined, "", timeKeep)
      assertCommandTrace(events, "query_list", "time-keep", (cwd) => timerArgs(cwd, ["timer", "list", "--tag=fixture"]), scratch.state, undefined, "", timeKeep)
      assertCommandTrace(events, "query_check", "time-keep", (cwd) => timerArgs(cwd, ["timer", "check"]), scratch.state, undefined, "", timeKeep)
      assertCommandTrace(events, "query_snapshot", "time-keep", (cwd) => timerArgs(cwd, ["timer", "list"]), scratch.state, undefined, "", timeKeep)
      assertNoCommands(events, ["bad_plan", "plan", "malformed_before", "deny", "malformed_after", "replay_deny", "replay_tool", "malformed_get"], "timer_set")
      assertStepsLeaveTreesUnchanged(events, ["bad_plan", "plan", "malformed_before", "deny", "malformed_after", "replay_deny", "replay_tool", "malformed_get"], "timer_set")
      const timerBeforeTree = treeAt(events, "deny")
      const timerAfterTree = treeAt(events, "approve")
      assertTreeRootsEqual(timerAfterTree, timerBeforeTree, ["project", "cache", "home", "tmp", "xdgConfig", "xdgState", "xdgData"], "timer_set approve")
      assertExactProjectKeys(timerBeforeTree["project"]!, ["notes.txt"], "timer_set before")
      assertExactProjectKeys(timerAfterTree["project"]!, ["notes.txt"], "timer_set after")
      expect(changedTreeKeys(timerBeforeTree["state"]!, timerAfterTree["state"]!), "timer_set complete state tree transition").toEqual([
        relative(scratch.state, timerStoreFile(scratch)).split(sep).join("/"),
      ])
      expect(timerAfterTree["project"]!["notes.txt"]).toEqual(timerBeforeTree["project"]!["notes.txt"])
      expect(timerAfterTree["state"]!["sibling/keeper.bin"]).toEqual(timerBeforeTree["state"]!["sibling/keeper.bin"])
      expect(timerAfterTree["cache"]!["sibling/keeper.bin"]).toEqual(timerBeforeTree["cache"]!["sibling/keeper.bin"])
      expect(timerAfterTree["xdgData"]!["opencode/keeper.bin"]).toEqual(timerBeforeTree["xdgData"]!["opencode/keeper.bin"])
      const after = captureState(scratch)
      expectSiblingsUnchanged(before, after, "timers")
      expect(canonical(after.timers)).toBe(canonical({
        ...(FIXTURE_REFERENCE.state["timers"] as Json),
        [SYNTHETIC_TIMER_NAME]: SYNTHETIC_TIMERS.created,
      }))
      const observed = observeEffect(events, "approve", before, after)
      assertEffectMatchesFixture(observed, "timer_set")
      expect(canonical({ ...observed, account: "other" })).not.toBe(canonical(observed))
      const timerEffects = {
        approve: ["spawn", "stdin", "spawn", "stdin"],
        query_get: ["spawn", "stdin"],
        query_list: ["spawn", "stdin"],
        query_check: ["spawn", "stdin"],
        query_snapshot: ["spawn", "stdin"],
      }
      const timerDecisions = {
        plan: "allow",
        deny: "deny",
        approve: "approve",
        replay_deny: "deny",
        replay_tool: "approve",
        query_get: "allow",
        query_list: "allow",
        query_check: "allow",
        query_snapshot: "allow",
      }
      const changedPermission = structuredClone(events)
      const changedApprove = changedPermission.find((event) => event.kind === "permission" && event["step"] === "approve")!
      ;(changedApprove["metadata"] as Json)["input"]["description"] = "changed metadata"
      expect(() => assertFreshPermissions(changedPermission, steps, timerDecisions, "timer_set changed permission metadata", { plan: planId })).toThrow()
      const prematureDispatch = structuredClone(events)
      const permissionIndex = prematureDispatch.findIndex((event) => event.kind === "permission" && event["step"] === "approve")
      const spawnIndex = prematureDispatch.findIndex((event, index) => index > permissionIndex && event.kind === "spawn")
      const [prematureSpawn] = prematureDispatch.splice(spawnIndex, 1)
      prematureDispatch.splice(permissionIndex, 0, prematureSpawn!)
      expect(prematureDispatch.filter((event) => event.kind === "spawn")).toHaveLength(stepSpawns(events, "approve").length + stepSpawns(events, "query_get").length + stepSpawns(events, "query_list").length + stepSpawns(events, "query_check").length + stepSpawns(events, "query_snapshot").length)
      expect(() => assertOrderedTrace(prematureDispatch, steps, timerEffects, "timer_set premature dispatch")).toThrow()
      expect(() => assertAttemptBoundary(prematureDispatch, { approve: 2, query_get: 1, query_list: 1, query_check: 1, query_snapshot: 1 }, "timer_set premature dispatch")).toThrow()
      const unexpectedSuccessStdin = structuredClone(events)
      stepStdin(unexpectedSuccessStdin, "approve")[0]!["data"] = "unexpected stdin"
      expect(() => assertTimeKeepSpawns(unexpectedSuccessStdin, "approve", scratch, timeKeep, [
        (cwd) => timerArgs(cwd, ["timer", "list"]),
        (cwd) => timerArgs(cwd, ["timer", "set", "--description=Fixture timer", "--tag=fixture", "--", SYNTHETIC_TIMER_NAME, "2027-01-01T00:00:00Z"]),
      ], "timer_set changed stdin")).toThrow()
      // Refusals and malformed calls leave the complete sandbox unchanged: capture the timer store bytes before replay.
      const storeBytes = readFileSync(timerStoreFile(scratch), "utf8")

      const restartSteps: Step[] = [
        { id: "restart_replay", door: "rpc", method: "timer_set", input: { planId }, ask: "approve" },
        { id: "restart_list", door: "rpc", method: "timer_list", input: { offset: 0, limit: 20 } },
      ]
      const traceBeforeRestart = readTrace(scratch.tracePath).length
      const restart = runChild(scratch, "timer-set-restart", restartSteps)
      const replayValue = expectSuccess(restart.results["restart_replay"], "restart replay")
      expect(canonical(replayValue)).toBe(canonical(approved))
      expect(canonical(expectSuccess(restart.results["restart_list"], "restart list"))).toBe(canonical({
        total: 2,
        count: 2,
        nextOffset: null,
        timers: [SYNTHETIC_TIMERS.existing, SYNTHETIC_TIMERS.created],
      }))
      const restartedEvents = readTrace(scratch.tracePath).slice(traceBeforeRestart)
      assertExactRequests(restartedEvents, restartSteps, {}, "timer_set restart")
      assertFreshPermissions(restartedEvents, restartSteps, { restart_replay: "approve", restart_list: "allow" }, "timer_set restart")
      assertOrderedTrace(restartedEvents, restartSteps, { restart_list: ["spawn", "stdin"] }, "timer_set restart")
      assertAttemptBoundary(restartedEvents, { restart_replay: 0, restart_list: 1 }, "timer_set restart")
      assertNoCommands(restartedEvents, ["restart_replay"], "timer_set restart")
      assertStepsLeaveTreesUnchanged(restartedEvents, ["restart_replay"], "timer_set restart")
      assertCommandTrace(restartedEvents, "restart_list", "time-keep", (cwd) => timerArgs(cwd, ["timer", "list"]), scratch.state, undefined, "", timeKeep)
      expect(readFileSync(timerStoreFile(scratch), "utf8")).toBe(storeBytes)
      expectSiblingsUnchanged(before, captureState(scratch), "timers")
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("timer_delete: irreversible commit is fresh-approved, applied once, replayed with zero second attempts and refuses missing or malformed reads", () => {
    const scratch = createScratch()
    try {
      preloadNative(scratch)
      seedTimers(scratch, [SYNTHETIC_TIMERS.existing])
      const planInput = clone(FIXTURE_REFERENCE.inputs["plan_timer_delete"]!) as Json
      const steps: Step[] = [
        { id: "plan", door: "rpc", method: "plan_timer_delete", input: planInput },
        { id: "deny", door: "rpc", method: "timer_delete", planFrom: "plan", ask: "deny" },
        { id: "approve", door: "rpc", method: "timer_delete", planFrom: "plan", ask: "approve" },
        { id: "malformed_after", door: "rpc", method: "timer_delete", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "replay_deny", door: "rpc", method: "timer_delete", planFrom: "plan", ask: "deny", planActive: false },
        { id: "replay_approve", door: "rpc", method: "timer_delete", planFrom: "plan", ask: "approve", planActive: false },
        { id: "query_missing", door: "rpc", method: "timer_get", input: { name: SYNTHETIC_EXISTING_TIMER_NAME } },
        { id: "query_list", door: "rpc", method: "timer_list", input: { offset: 0, limit: 20 } },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "timer-delete", steps)
      const planId = expectPlan(output.results["plan"], "plan_timer_delete")
      expectFailure(output.results["deny"], "PERMISSION_DENIED", "declined timer_delete ask")
      const approved = expectSuccess(output.results["approve"], "approved timer_delete")
      expect(approved).toEqual({ output: { name: SYNTHETIC_EXISTING_TIMER_NAME, deleted: true, deleted_tags: 1 }, trust: "untrusted" })
      expectFailure(output.results["malformed_after"], "PLAN_INVALID", "malformed timer_delete after write")
      expectFailure(output.results["replay_deny"], "PERMISSION_DENIED", "declined replay after delete")
      expect(canonical(expectSuccess(output.results["replay_approve"], "approved replay after delete"))).toBe(canonical(approved))
      const missing = expectFailure(output.results["query_missing"], "INPUT_INVALID", "missing timer_get")
      expect(missing.message).toContain("TIMER_NOT_FOUND")
      expect(canonical(expectSuccess(output.results["query_list"], "empty timer list"))).toBe(canonical({
        total: 0,
        count: 0,
        nextOffset: null,
        timers: [],
      }))
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, { plan: planId }, "timer_delete")
      assertFreshPermissions(events, steps, {
        plan: "allow",
        deny: "deny",
        approve: "approve",
        replay_deny: "deny",
        replay_approve: "approve",
        query_missing: "allow",
        query_list: "allow",
      }, "timer_delete", { plan: planId })
      const deleteEffects = {
        approve: ["spawn", "stdin"],
        query_missing: ["spawn", "stdin"],
        query_list: ["spawn", "stdin"],
      }
      assertOrderedTrace(events, steps, deleteEffects, "timer_delete")
      assertAttemptBoundary(events, {
        plan: 0,
        deny: 0,
        approve: 1,
        replay_approve: 0,
        query_missing: 1,
        query_list: 1,
      }, "timer_delete")
      const timeKeep = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "time-keep", SYNTHETIC_TARGET, "time-keep")
      const storeDirectory = join(timerStoreFile(scratch), "..")
      const timerArgs = (cwd: string, tail: readonly string[]) => [
        "--output=json",
        `--config=${join(cwd, "empty.toml")}`,
        `--data-dir=${storeDirectory}`,
        ...tail,
      ]
      const approve = assertCommandTrace(events, "approve", "time-keep", (cwd) => timerArgs(cwd, ["timer", "delete", "--", SYNTHETIC_EXISTING_TIMER_NAME]), scratch.state, undefined, "", timeKeep)
      expect(approve.spawn["command"]).toBe(timeKeep)
      expect(approve.stdin["data"]).toBe("")
      assertCommandTrace(events, "query_missing", "time-keep", (cwd) => timerArgs(cwd, ["timer", "get", "--", SYNTHETIC_EXISTING_TIMER_NAME]), scratch.state, undefined, "", timeKeep)
      assertCommandTrace(events, "query_list", "time-keep", (cwd) => timerArgs(cwd, ["timer", "list"]), scratch.state, undefined, "", timeKeep)
      assertNoCommands(events, ["plan", "deny", "malformed_after", "replay_deny", "replay_approve"], "timer_delete")
      assertStepsLeaveTreesUnchanged(events, ["plan", "deny", "malformed_after", "replay_deny", "replay_approve", "query_missing", "query_list"], "timer_delete")
      const deleteBeforeTree = treeAt(events, "deny")
      const deleteAfterTree = treeAt(events, "approve")
      assertTreeRootsEqual(deleteAfterTree, deleteBeforeTree, ["project", "cache", "home", "tmp", "xdgConfig", "xdgState", "xdgData"], "timer_delete approve")
      assertExactProjectKeys(deleteBeforeTree["project"]!, ["notes.txt"], "timer_delete before")
      assertExactProjectKeys(deleteAfterTree["project"]!, ["notes.txt"], "timer_delete after")
      expect(changedTreeKeys(deleteBeforeTree["state"]!, deleteAfterTree["state"]!), "timer_delete complete state tree transition").toEqual([
        relative(scratch.state, timerStoreFile(scratch)).split(sep).join("/"),
      ])
      expect(deleteAfterTree["project"]!["notes.txt"]).toEqual(deleteBeforeTree["project"]!["notes.txt"])
      expect(deleteAfterTree["state"]!["sibling/keeper.bin"]).toEqual(deleteBeforeTree["state"]!["sibling/keeper.bin"])
      expect(deleteAfterTree["cache"]!["sibling/keeper.bin"]).toEqual(deleteBeforeTree["cache"]!["sibling/keeper.bin"])
      expect(deleteAfterTree["xdgData"]!["opencode/keeper.bin"]).toEqual(deleteBeforeTree["xdgData"]!["opencode/keeper.bin"])
      const after = captureState(scratch)
      expect(after.timers).toEqual({})
      expectSiblingsUnchanged(before, after, "timers")
      assertEffectMatchesFixture(observeEffect(events, "approve", before, after), "timer_delete")
      const failedTimerStdin = structuredClone(events)
      stepStdin(failedTimerStdin, "query_missing")[0]!["data"] = "unexpected failed stdin"
      expect(() => assertCommandTrace(failedTimerStdin, "query_missing", "time-keep", (cwd) => timerArgs(cwd, ["timer", "get", "--", SYNTHETIC_EXISTING_TIMER_NAME]), scratch.state, undefined, "", timeKeep)).toThrow()
      const successfulDeleteStdin = structuredClone(events)
      stepStdin(successfulDeleteStdin, "approve")[0]!["data"] = "unexpected success stdin"
      expect(() => assertCommandTrace(successfulDeleteStdin, "approve", "time-keep", (cwd) => timerArgs(cwd, ["timer", "delete", "--", SYNTHETIC_EXISTING_TIMER_NAME]), scratch.state, undefined, "", timeKeep)).toThrow()
      const changedDeletePermission = structuredClone(events)
      const changedDeleteApprove = changedDeletePermission.find((event) => event.kind === "permission" && event["step"] === "approve")!
      ;(changedDeleteApprove["metadata"] as Json)["input"]["changes"] = "[\"changed\"]"
      expect(() => assertFreshPermissions(changedDeletePermission, steps, { plan: "allow", deny: "deny", approve: "approve", replay_deny: "deny", replay_approve: "approve", query_missing: "allow", query_list: "allow" }, "timer_delete changed permission metadata", { plan: planId })).toThrow()
      const storeBytes = readFileSync(timerStoreFile(scratch), "utf8")

      const restartSteps: Step[] = [
        { id: "restart_replay", door: "rpc", method: "timer_delete", input: { planId }, ask: "approve" },
        { id: "restart_list", door: "rpc", method: "timer_list", input: { offset: 0, limit: 20 } },
      ]
      const offset = readTrace(scratch.tracePath).length
      const restart = runChild(scratch, "timer-delete-restart", restartSteps)
      expect(canonical(expectSuccess(restart.results["restart_replay"], "restart delete replay"))).toBe(canonical(approved))
      expect(canonical(expectSuccess(restart.results["restart_list"], "restart list after delete"))).toBe(canonical({
        total: 0,
        count: 0,
        nextOffset: null,
        timers: [],
      }))
      const restartedEvents = readTrace(scratch.tracePath).slice(offset)
      assertExactRequests(restartedEvents, restartSteps, {}, "timer_delete restart")
      assertFreshPermissions(restartedEvents, restartSteps, { restart_replay: "approve", restart_list: "allow" }, "timer_delete restart")
      assertOrderedTrace(restartedEvents, restartSteps, { restart_list: ["spawn", "stdin"] }, "timer_delete restart")
      assertAttemptBoundary(restartedEvents, { restart_replay: 0, restart_list: 1 }, "timer_delete restart")
      assertNoCommands(restartedEvents, ["restart_replay"], "timer_delete restart")
      assertStepsLeaveTreesUnchanged(restartedEvents, ["restart_replay", "restart_list"], "timer_delete restart")
      assertCommandTrace(restartedEvents, "restart_list", "time-keep", (cwd) => timerArgs(cwd, ["timer", "list"]), scratch.state, undefined, "", timeKeep)
      expect(readFileSync(timerStoreFile(scratch), "utf8")).toBe(storeBytes)
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("speech_synthesize: fresh approval writes exact bytes once, rejects duplicate output and replays with zero second engine attempts", () => {
    const scratch = createScratch()
    try {
      preloadSpeech(scratch)
      const inputBytes = wav(0.1)
      expect(sha256(inputBytes)).toBe(SYNTHETIC_WAV_SHA256)
      writeFileSync(join(scratch.project, "fixture-input.wav"), inputBytes)
      const planInput = clone(FIXTURE_REFERENCE.inputs["plan_speech_synthesize"]!) as Json
      const steps: Step[] = [
        { id: "bad_plan", door: "rpc", method: "plan_speech_synthesize", input: { ...planInput, account: null }, skipPermission: true },
        { id: "plan", door: "rpc", method: "plan_speech_synthesize", input: planInput },
        { id: "deny", door: "rpc", method: "speech_synthesize", planFrom: "plan", ask: "deny" },
        { id: "approve", door: "rpc", method: "speech_synthesize", planFrom: "plan", ask: "approve" },
        { id: "malformed_after", door: "rpc", method: "speech_synthesize", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "replay_deny", door: "rpc", method: "speech_synthesize", planFrom: "plan", ask: "deny", planActive: false },
        { id: "replay_approve", door: "rpc", method: "speech_synthesize", planFrom: "plan", ask: "approve", planActive: false },
        { id: "plan_second", door: "rpc", method: "plan_speech_synthesize", input: planInput },
        { id: "duplicate", door: "rpc", method: "speech_synthesize", planFrom: "plan_second", ask: "approve" },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "speech-synth", steps)
      expectFailure(output.results["bad_plan"], "INPUT_INVALID", "malformed speech plan")
      const planId = expectPlan(output.results["plan"], "plan_speech_synthesize")
      expectFailure(output.results["deny"], "PERMISSION_DENIED", "declined speech synthesize ask")
      const approved = expectSuccess(output.results["approve"], "approved speech synthesize")
      const outputPath = join(scratch.project, SYNTHETIC_SPEECH_PATH)
      expect(approved).toEqual({
        output: { path: outputPath, ...SYNTHETIC_SPEECH_OUTPUT },
        trust: "untrusted",
      })
      expectFailure(output.results["malformed_after"], "PLAN_INVALID", "malformed synthesize after write")
      expectFailure(output.results["replay_deny"], "PERMISSION_DENIED", "declined synthesize replay")
      expect(canonical(expectSuccess(output.results["replay_approve"], "approved synthesize replay"))).toBe(canonical(approved))
      expectPlan(output.results["plan_second"], "plan_speech_synthesize")
      const secondPlanId = (output.results["plan_second"]!.value as Json).planId as string
      const duplicate = expectFailure(output.results["duplicate"], "INPUT_INVALID", "duplicate output refusal")
      expect(duplicate.message).toContain("OUTPUT_EXISTS")
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, { plan: planId, plan_second: secondPlanId }, "speech_synthesize")
      assertFreshPermissions(events, steps, {
        plan: "allow",
        deny: "deny",
        approve: "approve",
        replay_deny: "deny",
        replay_approve: "approve",
        plan_second: "allow",
        duplicate: "approve",
      }, "speech_synthesize", { plan: planId, plan_second: secondPlanId })
      assertOrderedTrace(events, steps, { approve: ["spawn", "stdin"] }, "speech_synthesize")
      assertAttemptBoundary(events, {
        plan: 0,
        deny: 0,
        approve: 1,
        replay_approve: 0,
        plan_second: 0,
        duplicate: 0,
      }, "speech_synthesize")
      const speechAssets = syntheticSpeechAssets()
      const speechByRole = Object.fromEntries(speechAssets.map((asset) => [asset.role, asset]))
      const engine = speechByRole["engine"]!
      const engineCommand = join(scratch.cacheRoot, engine.sha256, engine.name)
      const command = assertCommandTrace(events, "approve", engine.name, () => [], scratch.state, undefined, (data, cwd) => assertSpeechStdinPayload(data, scratch, cwd), engineCommand)
      expect(command.spawn["command"]).toBe(engineCommand)
      assertNoCommands(events, ["bad_plan", "plan", "deny", "malformed_after", "replay_deny", "replay_approve", "plan_second", "duplicate"], "speech_synthesize")
      assertStepsLeaveTreesUnchanged(events, ["bad_plan", "plan", "deny", "malformed_after", "replay_deny", "replay_approve", "plan_second", "duplicate"], "speech_synthesize")
      const speechBeforeTree = treeAt(events, "deny")
      const speechAfterTree = treeAt(events, "approve")
      assertTreeRootsEqual(speechAfterTree, speechBeforeTree, ["state", "cache", "home", "tmp", "xdgConfig", "xdgState", "xdgData"], "speech_synthesize approve")
      expect(changedTreeKeys(speechBeforeTree["project"]!, speechAfterTree["project"]!), "speech_synthesize complete project tree transition").toEqual([
        SYNTHETIC_SPEECH_PATH,
      ])
      expect(Object.keys(speechBeforeTree["project"]!).sort()).toEqual([".", "fixture-input.wav", "notes.txt"])
      expect(Object.keys(speechAfterTree["project"]!).sort()).toEqual([".", "fixture-input.wav", SYNTHETIC_SPEECH_PATH, "notes.txt"])
      expect(speechAfterTree["project"]!["notes.txt"]).toEqual(speechBeforeTree["project"]!["notes.txt"])
      expect(speechAfterTree["project"]!["fixture-input.wav"]).toEqual(speechBeforeTree["project"]!["fixture-input.wav"])
      expect(speechAfterTree["state"]!["sibling/keeper.bin"]).toEqual(speechBeforeTree["state"]!["sibling/keeper.bin"])
      expect(speechAfterTree["cache"]!["sibling/keeper.bin"]).toEqual(speechBeforeTree["cache"]!["sibling/keeper.bin"])
      expect(speechAfterTree["xdgData"]!["opencode/keeper.bin"]).toEqual(speechBeforeTree["xdgData"]!["opencode/keeper.bin"])
      const after = captureState(scratch)
      expect(readFileSync(join(scratch.project, "notes.txt"), "utf8")).toBe("synthetic project note\n")
      expect(Object.keys(after.speechFiles)).toEqual(["fixture-input.wav", SYNTHETIC_SPEECH_PATH])
      expect(after.speechFiles["fixture-input.wav"]).toEqual(before.speechFiles["fixture-input.wav"])
      expectSiblingsUnchanged(before, after, "speechFiles")
      assertEffectMatchesFixture(observeEffect(events, "approve", before, after), "speech_synthesize")
      const bytesBefore = readFileSync(outputPath)
      const statBefore = statSync(outputPath)
      expect(bytesBefore.length).toBe(SYNTHETIC_SPEECH_OUTPUT.bytes)
      expect(sha256(bytesBefore)).toBe(SYNTHETIC_SPEECH_OUTPUT.sha256)

      const restartSteps: Step[] = [
        { id: "restart_replay", door: "rpc", method: "speech_synthesize", input: { planId }, ask: "approve" },
      ]
      const offset = readTrace(scratch.tracePath).length
      const restart = runChild(scratch, "speech-synth-restart", restartSteps)
      expect(canonical(expectSuccess(restart.results["restart_replay"], "restart speech replay"))).toBe(canonical(approved))
      const restartedEvents = readTrace(scratch.tracePath).slice(offset)
      assertExactRequests(restartedEvents, restartSteps, {}, "speech_synthesize restart")
      assertFreshPermissions(restartedEvents, restartSteps, { restart_replay: "approve" }, "speech_synthesize restart")
      assertOrderedTrace(restartedEvents, restartSteps, {}, "speech_synthesize restart")
      assertAttemptBoundary(restartedEvents, { restart_replay: 0 }, "speech_synthesize restart")
      assertNoCommands(restartedEvents, ["restart_replay"], "speech_synthesize restart")
      assertStepsLeaveTreesUnchanged(restartedEvents, ["restart_replay"], "speech_synthesize restart")
      const statAfter = statSync(outputPath)
      expect(statAfter.ino).toBe(statBefore.ino)
      expect(statAfter.size).toBe(statBefore.size)
      expect(statAfter.mtimeMs).toBe(statBefore.mtimeMs)
      expect(Buffer.compare(readFileSync(outputPath), bytesBefore)).toBe(0)
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("native_install: exact release fetch order, verified cache bytes, declined and replay attempts and fresh-plan no-op", () => {
    const scratch = createScratch()
    try {
      const steps: Step[] = [
        { id: "bad_plan", door: "rpc", method: "plan_native_install", input: { extra: null }, skipPermission: true },
        { id: "plan", door: "rpc", method: "plan_native_install", input: {} },
        { id: "malformed_before", door: "rpc", method: "native_install", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "deny", door: "rpc", method: "native_install", planFrom: "plan", ask: "deny" },
        { id: "approve", door: "rpc", method: "native_install", planFrom: "plan", ask: "approve" },
        { id: "malformed_after", door: "rpc", method: "native_install", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "replay_deny", door: "rpc", method: "native_install", planFrom: "plan", ask: "deny", planActive: false },
        { id: "replay_approve", door: "rpc", method: "native_install", planFrom: "plan", ask: "approve", planActive: false },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "native-install", steps)
      expectFailure(output.results["bad_plan"], "INPUT_INVALID", "malformed native plan")
      const planId = expectPlan(output.results["plan"], "plan_native_install")
      expectFailure(output.results["malformed_before"], "PLAN_INVALID", "malformed native commit before install")
      expectFailure(output.results["deny"], "PERMISSION_DENIED", "declined native install ask")
      const assets = SYNTHETIC_NATIVE_MANIFEST.modules
      const timeBytes = assets["time-keep"][SYNTHETIC_TARGET as "linux-x64-gnu" | "linux-arm64-gnu" | "darwin-arm64" | "darwin-x64"]!.executable.bytes
      const weatherBytes = assets["weather-signal"][SYNTHETIC_TARGET as "linux-x64-gnu" | "linux-arm64-gnu" | "darwin-arm64" | "darwin-x64"]!.executable.bytes
      const expectedCommit = {
        output: {
          downloaded: [
            { name: "time-keep", bytes: timeBytes },
            { name: "weather-signal", bytes: weatherBytes },
          ],
          bytes: timeBytes + weatherBytes,
          cacheDirectory: scratch.cacheRoot,
        },
        trust: "untrusted",
      }
      const approved = expectSuccess(output.results["approve"], "approved native install")
      expect(approved).toEqual(expectedCommit)
      expectFailure(output.results["malformed_after"], "PLAN_INVALID", "malformed native commit after install")
      expectFailure(output.results["replay_deny"], "PERMISSION_DENIED", "declined native replay")
      expect(canonical(expectSuccess(output.results["replay_approve"], "approved native replay"))).toBe(canonical(approved))
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, { plan: planId }, "native_install")
      assertFreshPermissions(events, steps, {
        plan: "allow",
        deny: "deny",
        approve: "approve",
        replay_deny: "deny",
        replay_approve: "approve",
      }, "native_install", { plan: planId })
      assertOrderedTrace(events, steps, { approve: ["fetch", "fetch", "fetch"] }, "native_install")
      assertAttemptBoundary(events, { plan: 0, deny: 0, approve: 3, replay_approve: 0 }, "native_install")
      expect(stepFetches(events, "approve")).toEqual([
        expectedFetch(SYNTHETIC_RELEASE_URLS.nativeManifest),
        expectedFetch(SYNTHETIC_RELEASE_URLS.nativeFiles["time-keep"]),
        expectedFetch(SYNTHETIC_RELEASE_URLS.nativeFiles["weather-signal"]),
      ])
      expect(stepSpawns(events, "approve")).toEqual([])
      expect(stepStdin(events, "approve")).toEqual([])
      assertNoCommands(events, ["bad_plan", "plan", "malformed_before", "deny", "malformed_after", "replay_deny", "replay_approve"], "native_install")
      assertStepsLeaveTreesUnchanged(events, ["bad_plan", "plan", "malformed_before", "deny", "malformed_after", "replay_deny", "replay_approve"], "native_install")
      const beforeApproveTree = treeAt(events, "deny")
      const afterApproveTree = treeAt(events, "approve")
      assertTreeRootsEqual(afterApproveTree, beforeApproveTree, ["state", "project", "home", "tmp", "xdgConfig", "xdgState", "xdgData"], "native_install")
      assertExactProjectKeys(beforeApproveTree["project"]!, ["notes.txt"], "native_install before")
      assertExactProjectKeys(afterApproveTree["project"]!, ["notes.txt"], "native_install after")
      expect(afterApproveTree["xdgData"]!["opencode/keeper.bin"]).toEqual(beforeApproveTree["xdgData"]!["opencode/keeper.bin"])
      assertCacheInstallTransition(
        scratch,
        beforeApproveTree["cache"]!,
        afterApproveTree["cache"]!,
        ((FIXTURE_REFERENCE.expectedEffects["native_install"] as Json)["state"] as Json)["after"] as Json,
        "native_install",
      )
      const after = captureState(scratch)
      expect(after.timers).toEqual({})
      expect(after.speechFiles).toEqual({})
      expect(after.cacheSpeech).toEqual({})
      expectSiblingsUnchanged(before, after, "cacheNative")
      assertEffectMatchesFixture(observeEffect(events, "approve", before, after), "native_install")
      const cacheBeforeRestart = canonical(captureCache(scratch))
      const restartSteps: Step[] = [
        { id: "restart_replay", door: "rpc", method: "native_install", input: { planId }, ask: "approve" },
        { id: "fresh_plan", door: "rpc", method: "plan_native_install", input: {} },
        { id: "fresh_commit", door: "rpc", method: "native_install", planFrom: "fresh_plan", ask: "approve" },
      ]
      const offset = readTrace(scratch.tracePath).length
      const restart = runChild(scratch, "native-install-restart", restartSteps)
      expect(canonical(expectSuccess(restart.results["restart_replay"], "restart native replay"))).toBe(canonical(approved))
      const freshPlanId = expectPlan(restart.results["fresh_plan"], "plan_native_install")
      expectSuccess(restart.results["fresh_commit"], "fresh native install")
      expect(restart.results["fresh_commit"]!.value).toEqual({
        output: { downloaded: [], bytes: 0, cacheDirectory: scratch.cacheRoot },
        trust: "untrusted",
      })
      const restartedEvents = readTrace(scratch.tracePath).slice(offset)
      assertExactRequests(restartedEvents, restartSteps, { fresh_plan: freshPlanId }, "native_install restart")
      assertFreshPermissions(restartedEvents, restartSteps, {
        restart_replay: "approve",
        fresh_plan: "allow",
        fresh_commit: "approve",
      }, "native_install restart", { fresh_plan: freshPlanId })
      assertOrderedTrace(restartedEvents, restartSteps, {}, "native_install restart")
      assertAttemptBoundary(restartedEvents, { restart_replay: 0, fresh_plan: 0, fresh_commit: 0 }, "native_install restart")
      assertNoCommands(restartedEvents, ["restart_replay", "fresh_plan", "fresh_commit"], "native_install restart")
      assertStepsLeaveTreesUnchanged(restartedEvents, ["restart_replay", "fresh_plan", "fresh_commit"], "native_install restart")
      expect(canonical(captureCache(scratch))).toBe(cacheBeforeRestart)
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("speech_install: exact asset fetch order, verified cache bytes, declined and replay attempts and fresh-plan no-op", () => {
    const scratch = createScratch()
    try {
      const steps: Step[] = [
        { id: "bad_plan", door: "rpc", method: "plan_speech_install", input: { extra: null }, skipPermission: true },
        { id: "plan", door: "rpc", method: "plan_speech_install", input: {} },
        { id: "malformed_before", door: "rpc", method: "speech_install", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "deny", door: "rpc", method: "speech_install", planFrom: "plan", ask: "deny" },
        { id: "approve", door: "rpc", method: "speech_install", planFrom: "plan", ask: "approve" },
        { id: "malformed_after", door: "rpc", method: "speech_install", planFrom: "plan", inputExtra: { account: null, extra: null }, skipPermission: true },
        { id: "replay_deny", door: "rpc", method: "speech_install", planFrom: "plan", ask: "deny", planActive: false },
        { id: "replay_approve", door: "rpc", method: "speech_install", planFrom: "plan", ask: "approve", planActive: false },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "speech-install", steps)
      expectFailure(output.results["bad_plan"], "INPUT_INVALID", "malformed speech install plan")
      const planId = expectPlan(output.results["plan"], "plan_speech_install")
      expectFailure(output.results["malformed_before"], "PLAN_INVALID", "malformed speech install commit")
      expectFailure(output.results["deny"], "PERMISSION_DENIED", "declined speech install ask")
      const assets = syntheticSpeechAssets()
      const expectedCommit = {
        output: {
          downloaded: assets.map((asset) => ({ name: asset.name, bytes: asset.bytes })),
          bytes: assets.reduce((sum, asset) => sum + asset.bytes, 0),
          cacheDirectory: scratch.cacheRoot,
        },
        trust: "untrusted",
      }
      const approved = expectSuccess(output.results["approve"], "approved speech install")
      expect(approved).toEqual(expectedCommit)
      expectFailure(output.results["malformed_after"], "PLAN_INVALID", "malformed speech install after install")
      expectFailure(output.results["replay_deny"], "PERMISSION_DENIED", "declined speech install replay")
      expect(canonical(expectSuccess(output.results["replay_approve"], "approved speech install replay"))).toBe(canonical(approved))
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, { plan: planId }, "speech_install")
      assertFreshPermissions(events, steps, {
        plan: "allow",
        deny: "deny",
        approve: "approve",
        replay_deny: "deny",
        replay_approve: "approve",
      }, "speech_install", { plan: planId })
      assertOrderedTrace(events, steps, { approve: ["fetch", "fetch", "fetch", "fetch", "fetch"] }, "speech_install")
      assertAttemptBoundary(events, { plan: 0, deny: 0, approve: 5, replay_approve: 0 }, "speech_install")
      expect(stepFetches(events, "approve")).toEqual(assets.map((asset) => expectedFetch(asset.url)))
      expect(stepSpawns(events, "approve")).toEqual([])
      expect(stepStdin(events, "approve")).toEqual([])
      assertNoCommands(events, ["bad_plan", "plan", "malformed_before", "deny", "malformed_after", "replay_deny", "replay_approve"], "speech_install")
      assertStepsLeaveTreesUnchanged(events, ["bad_plan", "plan", "malformed_before", "deny", "malformed_after", "replay_deny", "replay_approve"], "speech_install")
      const beforeApproveTree = treeAt(events, "deny")
      const afterApproveTree = treeAt(events, "approve")
      assertTreeRootsEqual(afterApproveTree, beforeApproveTree, ["state", "project", "home", "tmp", "xdgConfig", "xdgState", "xdgData"], "speech_install")
      assertExactProjectKeys(beforeApproveTree["project"]!, ["notes.txt"], "speech_install before")
      assertExactProjectKeys(afterApproveTree["project"]!, ["notes.txt"], "speech_install after")
      expect(afterApproveTree["xdgData"]!["opencode/keeper.bin"]).toEqual(beforeApproveTree["xdgData"]!["opencode/keeper.bin"])
      assertCacheInstallTransition(
        scratch,
        beforeApproveTree["cache"]!,
        afterApproveTree["cache"]!,
        ((FIXTURE_REFERENCE.expectedEffects["speech_install"] as Json)["state"] as Json)["after"] as Json,
        "speech_install",
      )
      const after = captureState(scratch)
      expect(after.timers).toEqual({})
      expect(after.speechFiles).toEqual({})
      expect(after.cacheNative).toEqual({})
      expectSiblingsUnchanged(before, after, "cacheSpeech")
      assertEffectMatchesFixture(observeEffect(events, "approve", before, after), "speech_install")
      const cacheBeforeRestart = canonical(captureCache(scratch))
      const restartSteps: Step[] = [
        { id: "restart_replay", door: "rpc", method: "speech_install", input: { planId }, ask: "approve" },
        { id: "fresh_plan", door: "rpc", method: "plan_speech_install", input: {} },
        { id: "fresh_commit", door: "rpc", method: "speech_install", planFrom: "fresh_plan", ask: "approve" },
      ]
      const offset = readTrace(scratch.tracePath).length
      const restart = runChild(scratch, "speech-install-restart", restartSteps)
      expect(canonical(expectSuccess(restart.results["restart_replay"], "restart speech install replay"))).toBe(canonical(approved))
      const freshPlanValue = expectSuccess(restart.results["fresh_plan"], "fresh speech plan")
      expect(typeof freshPlanValue.planId).toBe("string")
      expect(freshPlanValue.planId.length).toBeGreaterThan(0)
      const referencePlan = clone((FIXTURE_REFERENCE.answers["plans"] as Json)["plan_speech_install"])
      referencePlan.output.assets = referencePlan.output.assets.map((asset: Json) => ({ ...asset, state: "cached" }))
      const { planId: _freshPlanId, ...freshRest } = freshPlanValue
      expect(freshRest).toEqual(referencePlan)
      expect(restart.results["fresh_commit"]!.value).toEqual({
        output: { downloaded: [], bytes: 0, cacheDirectory: scratch.cacheRoot },
        trust: "untrusted",
      })
      const restartedEvents = readTrace(scratch.tracePath).slice(offset)
      assertExactRequests(restartedEvents, restartSteps, { fresh_plan: freshPlanValue.planId as string }, "speech_install restart")
      assertFreshPermissions(restartedEvents, restartSteps, {
        restart_replay: "approve",
        fresh_plan: "allow",
        fresh_commit: "approve",
      }, "speech_install restart", { fresh_plan: freshPlanValue.planId as string })
      assertOrderedTrace(restartedEvents, restartSteps, {}, "speech_install restart")
      assertAttemptBoundary(restartedEvents, { restart_replay: 0, fresh_plan: 0, fresh_commit: 0 }, "speech_install restart")
      assertNoCommands(restartedEvents, ["restart_replay", "fresh_plan", "fresh_commit"], "speech_install restart")
      assertStepsLeaveTreesUnchanged(restartedEvents, ["restart_replay", "fresh_plan", "fresh_commit"], "speech_install restart")
      expect(canonical(captureCache(scratch))).toBe(cacheBeforeRestart)
      for (const asset of assets) {
        const info = lstatSync(join(scratch.cacheRoot, asset.sha256, asset.name))
        expect(info.mode & 0o777).toBe(asset.mode)
      }
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("applied writes lose their response, keep exact persisted effects and replay as uncertain with zero repeated dispatch", () => {
    {
      const scratch = createScratch()
      try {
        preloadNative(scratch)
        seedTimers(scratch, [SYNTHETIC_TIMERS.existing])
        const planOut = runChild(scratch, "crash-timer-set-plan", [
          { id: "plan", door: "rpc", method: "plan_timer_set", input: clone(FIXTURE_REFERENCE.inputs["plan_timer_set"]!) },
        ])
        const planId = expectPlan(planOut.results["plan"], "plan_timer_set")
        const offset = readTrace(scratch.tracePath).length
        runChildCrash(scratch, "crash-timer-set", [
          { id: "commit", door: "rpc", method: "timer_set", input: { planId }, ask: "approve" },
        ], { on: "programClose", program: "time-keep", args: ["timer", "set"] })
        const crashEvents = readTrace(scratch.tracePath).slice(offset)
        expect(canonical(captureTimers(scratch))).toBe(canonical({
          ...(FIXTURE_REFERENCE.state["timers"] as Json),
          [SYNTHETIC_TIMER_NAME]: SYNTHETIC_TIMERS.created,
        }))
        expect(readFileSync(join(scratch.project, "notes.txt"), "utf8")).toBe("synthetic project note\n")
        expect(readFileSync(join(scratch.state, "sibling", "keeper.bin"), "utf8")).toBe("synthetic state sibling\n")
        const crashTrees = captureFullTrees(scratch)
        expect(journalRow(scratch, planId)).toMatchObject({ state: "executing", dispatched: 1 })
        const restartSteps: Step[] = [{ id: "replay", door: "rpc", method: "timer_set", input: { planId }, ask: "approve" }]
        const restartOffset = readTrace(scratch.tracePath).length
        const restart = runChild(scratch, "crash-timer-set-restart", restartSteps)
        const restartEvents = readTrace(scratch.tracePath).slice(restartOffset)
        assertExactRequests(restartEvents, restartSteps, {}, "crash timer_set restart")
        expect(permissionSummaries(restartEvents)).toEqual([])
        const timeKeep = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "time-keep", SYNTHETIC_TARGET, "time-keep")
        const storeDirectory = join(timerStoreFile(scratch), "..")
        const timerArgs = (cwd: string, tail: readonly string[]) => [
          "--output=json",
          `--config=${join(cwd, "empty.toml")}`,
          `--data-dir=${storeDirectory}`,
          ...tail,
        ]
        assertLostResponse(scratch, planId, "timer_set", {
          spawns: 2,
          fetches: 0,
          orderedKinds: ["request", "permission", "spawn", "stdin", "spawn", "stdin"],
          verify: (events) => {
            assertCrashSpawns(events, scratch, "time-keep", timeKeep, [
              (cwd) => timerArgs(cwd, ["timer", "list"]),
              (cwd) => timerArgs(cwd, ["timer", "set", "--description=Fixture timer", "--tag=fixture", "--", SYNTHETIC_TIMER_NAME, "2027-01-01T00:00:00Z"]),
            ], ["", ""], "crash timer_set")
            assertCrashFetches(events, [], "crash timer_set")
          },
        }, crashEvents, restart.results["replay"]!, restartEvents, "replay", "timer_set lost response")
        expect(canonical(captureFullTrees(scratch))).toBe(canonical(crashTrees))
      } finally {
        rmSync(scratch.root, { recursive: true, force: true })
      }
    }
    {
      const scratch = createScratch()
      try {
        preloadNative(scratch)
        seedTimers(scratch, [SYNTHETIC_TIMERS.existing])
        const planOut = runChild(scratch, "crash-timer-delete-plan", [
          { id: "plan", door: "rpc", method: "plan_timer_delete", input: clone(FIXTURE_REFERENCE.inputs["plan_timer_delete"]!) },
        ])
        const planId = expectPlan(planOut.results["plan"], "plan_timer_delete")
        const offset = readTrace(scratch.tracePath).length
        runChildCrash(scratch, "crash-timer-delete", [
          { id: "commit", door: "rpc", method: "timer_delete", input: { planId }, ask: "approve" },
        ], { on: "programClose", program: "time-keep", args: ["timer", "delete"] })
        const crashEvents = readTrace(scratch.tracePath).slice(offset)
        expect(captureTimers(scratch)).toEqual({})
        const crashTrees = captureFullTrees(scratch)
        expect(journalRow(scratch, planId)).toMatchObject({ state: "executing", dispatched: 1 })
        const restartSteps: Step[] = [{ id: "replay", door: "rpc", method: "timer_delete", input: { planId }, ask: "approve" }]
        const restartOffset = readTrace(scratch.tracePath).length
        const restart = runChild(scratch, "crash-timer-delete-restart", restartSteps)
        const restartEvents = readTrace(scratch.tracePath).slice(restartOffset)
        assertExactRequests(restartEvents, restartSteps, {}, "crash timer_delete restart")
        expect(permissionSummaries(restartEvents)).toEqual([])
        const timeKeep = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "time-keep", SYNTHETIC_TARGET, "time-keep")
        const storeDirectory = join(timerStoreFile(scratch), "..")
        const timerArgs = (cwd: string, tail: readonly string[]) => [
          "--output=json",
          `--config=${join(cwd, "empty.toml")}`,
          `--data-dir=${storeDirectory}`,
          ...tail,
        ]
        assertLostResponse(scratch, planId, "timer_delete", {
          spawns: 1,
          fetches: 0,
          orderedKinds: ["request", "permission", "spawn", "stdin"],
          verify: (events) => {
            assertCrashSpawns(events, scratch, "time-keep", timeKeep, [
              (cwd) => timerArgs(cwd, ["timer", "delete", "--", SYNTHETIC_EXISTING_TIMER_NAME]),
            ], [""], "crash timer_delete")
            assertCrashFetches(events, [], "crash timer_delete")
          },
        }, crashEvents, restart.results["replay"]!, restartEvents, "replay", "timer_delete lost response")
        expect(canonical(captureFullTrees(scratch))).toBe(canonical(crashTrees))
      } finally {
        rmSync(scratch.root, { recursive: true, force: true })
      }
    }
    {
      const scratch = createScratch()
      try {
        preloadSpeech(scratch)
        writeFileSync(join(scratch.project, "fixture-input.wav"), wav(0.1))
        const planOut = runChild(scratch, "crash-speech-synthesize-plan", [
          { id: "plan", door: "rpc", method: "plan_speech_synthesize", input: clone(FIXTURE_REFERENCE.inputs["plan_speech_synthesize"]!) },
        ])
        const planId = expectPlan(planOut.results["plan"], "plan_speech_synthesize")
        const outputPath = join(scratch.project, SYNTHETIC_SPEECH_PATH)
        const offset = readTrace(scratch.tracePath).length
        runChildCrash(scratch, "crash-speech-synthesize", [
          { id: "commit", door: "rpc", method: "speech_synthesize", input: { planId }, ask: "approve" },
        ], { on: "writeFile", path: outputPath })
        const crashEvents = readTrace(scratch.tracePath).slice(offset)
        const bytes = readFileSync(outputPath)
        expect(bytes.length).toBe(SYNTHETIC_SPEECH_OUTPUT.bytes)
        expect(sha256(bytes)).toBe(SYNTHETIC_SPEECH_OUTPUT.sha256)
        const crashTrees = captureFullTrees(scratch)
        expect(journalRow(scratch, planId)).toMatchObject({ state: "executing", dispatched: 1 })
        const restartSteps: Step[] = [{ id: "replay", door: "rpc", method: "speech_synthesize", input: { planId }, ask: "approve" }]
        const restartOffset = readTrace(scratch.tracePath).length
        const restart = runChild(scratch, "crash-speech-synthesize-restart", restartSteps)
        const restartEvents = readTrace(scratch.tracePath).slice(restartOffset)
        assertExactRequests(restartEvents, restartSteps, {}, "crash speech_synthesize restart")
        expect(permissionSummaries(restartEvents)).toEqual([])
        const engine = syntheticSpeechAssets().find((asset) => asset.role === "engine")!
        const engineCommand = join(scratch.cacheRoot, engine.sha256, engine.name)
        assertLostResponse(scratch, planId, "speech_synthesize", {
          spawns: 1,
          fetches: 0,
          orderedKinds: ["request", "permission", "spawn", "stdin"],
          verify: (events) => {
            assertCrashSpawns(events, scratch, engine.name, engineCommand, [() => []], [
              (data, cwd) => assertSpeechStdinPayload(data, scratch, cwd),
            ], "crash speech_synthesize")
            assertCrashFetches(events, [], "crash speech_synthesize")
          },
        }, crashEvents, restart.results["replay"]!, restartEvents, "replay", "speech_synthesize lost response")
        expect(canonical(captureFullTrees(scratch))).toBe(canonical(crashTrees))
        expect(Buffer.compare(readFileSync(outputPath), bytes)).toBe(0)
      } finally {
        rmSync(scratch.root, { recursive: true, force: true })
      }
    }
    {
      const scratch = createScratch()
      try {
        const planOut = runChild(scratch, "crash-native-install-plan", [
          { id: "plan", door: "rpc", method: "plan_native_install", input: {} },
        ])
        const planId = expectPlan(planOut.results["plan"], "plan_native_install")
        const offset = readTrace(scratch.tracePath).length
        const weatherTarget = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "weather-signal", SYNTHETIC_TARGET, "weather-signal")
        runChildCrash(scratch, "crash-native-install", [
          { id: "commit", door: "rpc", method: "native_install", input: { planId }, ask: "approve" },
        ], { on: "rm", under: join(weatherTarget, "..") })
        const crashEvents = readTrace(scratch.tracePath).slice(offset)
        const crashCache = captureCache(scratch)
        assertEffectMatchesFixture({
          operation: "native.cache.install",
          account: "default",
          target: "native",
          state: { path: ["cache", "native"], before: {}, after: crashCache.native },
        }, "native_install", "native_install crash")
        expect(crashCache.speech).toEqual({})
        const crashTrees = captureFullTrees(scratch)
        expect(journalRow(scratch, planId)).toMatchObject({ state: "executing", dispatched: 1 })
        const restartSteps: Step[] = [{ id: "replay", door: "rpc", method: "native_install", input: { planId }, ask: "approve" }]
        const restartOffset = readTrace(scratch.tracePath).length
        const restart = runChild(scratch, "crash-native-install-restart", restartSteps)
        const restartEvents = readTrace(scratch.tracePath).slice(restartOffset)
        assertExactRequests(restartEvents, restartSteps, {}, "crash native_install restart")
        expect(permissionSummaries(restartEvents)).toEqual([])
        assertLostResponse(scratch, planId, "native_install", {
          spawns: 0,
          fetches: 3,
          orderedKinds: ["request", "permission", "fetch", "fetch", "fetch"],
          verify: (events) => {
            expect(events.filter((event) => event.kind === "spawn" || event.kind === "stdin")).toEqual([])
            assertCrashFetches(events, [
              SYNTHETIC_RELEASE_URLS.nativeManifest,
              SYNTHETIC_RELEASE_URLS.nativeFiles["time-keep"],
              SYNTHETIC_RELEASE_URLS.nativeFiles["weather-signal"],
            ], "crash native_install")
          },
        }, crashEvents, restart.results["replay"]!, restartEvents, "replay", "native_install lost response")
        expect(canonical(captureFullTrees(scratch))).toBe(canonical(crashTrees))
      } finally {
        rmSync(scratch.root, { recursive: true, force: true })
      }
    }
    {
      const scratch = createScratch()
      try {
        const planOut = runChild(scratch, "crash-speech-install-plan", [
          { id: "plan", door: "rpc", method: "plan_speech_install", input: {} },
        ])
        const planId = expectPlan(planOut.results["plan"], "plan_speech_install")
        const assets = syntheticSpeechAssets()
        const last = assets[assets.length - 1]!
        const offset = readTrace(scratch.tracePath).length
        runChildCrash(scratch, "crash-speech-install", [
          { id: "commit", door: "rpc", method: "speech_install", input: { planId }, ask: "approve" },
        ], { on: "rmdir", path: join(scratch.cacheRoot, last.sha256, ".lock") })
        const crashEvents = readTrace(scratch.tracePath).slice(offset)
        const crashCache = captureCache(scratch)
        assertEffectMatchesFixture({
          operation: "speech.cache.install",
          account: "default",
          target: "speech",
          state: { path: ["cache", "speech"], before: {}, after: crashCache.speech },
        }, "speech_install", "speech_install crash")
        expect(crashCache.native).toEqual({})
        const crashTrees = captureFullTrees(scratch)
        expect(journalRow(scratch, planId)).toMatchObject({ state: "executing", dispatched: 1 })
        const restartSteps: Step[] = [{ id: "replay", door: "rpc", method: "speech_install", input: { planId }, ask: "approve" }]
        const restartOffset = readTrace(scratch.tracePath).length
        const restart = runChild(scratch, "crash-speech-install-restart", restartSteps)
        const restartEvents = readTrace(scratch.tracePath).slice(restartOffset)
        assertExactRequests(restartEvents, restartSteps, {}, "crash speech_install restart")
        expect(permissionSummaries(restartEvents)).toEqual([])
        assertLostResponse(scratch, planId, "speech_install", {
          spawns: 0,
          fetches: 5,
          orderedKinds: ["request", "permission", "fetch", "fetch", "fetch", "fetch", "fetch"],
          verify: (events) => {
            expect(events.filter((event) => event.kind === "spawn" || event.kind === "stdin")).toEqual([])
            assertCrashFetches(events, assets.map((asset) => asset.url), "crash speech_install")
          },
        }, crashEvents, restart.results["replay"]!, restartEvents, "replay", "speech_install lost response")
        expect(canonical(captureFullTrees(scratch))).toBe(canonical(crashTrees))
      } finally {
        rmSync(scratch.root, { recursive: true, force: true })
      }
    }
  }, 120_000)
})

function expectedWeatherArgs(op: string, input: Json, configPath: string): string[] {
  const endpoints = [
    "--forecast-base-url=https://api.open-meteo.com/v1/forecast",
    "--geocode-base-url=https://geocoding-api.open-meteo.com/v1/search",
    "--historical-base-url=https://archive-api.open-meteo.com/v1/archive",
  ]
  const opArg = op === "demand_signal" ? "signal" : op
  const args = ["--output=json", `--config=${configPath}`, "--timeout=10s", ...endpoints, opArg]
  if (input["country"] !== undefined) args.push(`--country=${input["country"]}`)
  if ("count" in input) args.push(`--count=${input["count"]}`)
  if ("days" in input) args.push(`--days=${input["days"]}`)
  if ("hours" in input) args.push(`--hours=${input["hours"]}`)
  if (op === "demand_signal" || op === "summary") args.push("--profile=demand")
  args.push("--", String("query" in input ? input["query"] : input["location"]))
  return args
}

describe("timers, sessions and weather real callback coverage", () => {
  test("weather methods answer complete synthetic results and refuse malformed calls before any program spawn", () => {
    const scratch = createScratch()
    try {
      preloadNative(scratch)
      const inputs = FIXTURE_REFERENCE.inputs
      const cases: readonly { readonly id: string; readonly method: string; readonly input: Json; readonly op: string; readonly expected: unknown }[] = [
        { id: "geocode", method: "weather_geocode", input: clone(inputs["weather_geocode"]!) as Json, op: "geocode", expected: (FIXTURE_REFERENCE.answers["weather"] as Json)["weather_geocode"] },
        { id: "current", method: "weather_current", input: clone(inputs["weather_current"]!) as Json, op: "current", expected: (FIXTURE_REFERENCE.answers["weather"] as Json)["weather_current"] },
        { id: "daily", method: "weather_daily", input: clone(inputs["weather_daily"]!) as Json, op: "daily", expected: (FIXTURE_REFERENCE.answers["weather"] as Json)["weather_daily"] },
        { id: "hourly", method: "weather_hourly", input: clone(inputs["weather_hourly"]!) as Json, op: "hourly", expected: (FIXTURE_REFERENCE.answers["weather"] as Json)["weather_hourly"] },
        { id: "signal", method: "weather_demand_signal", input: clone(inputs["weather_demand_signal"]!) as Json, op: "demand_signal", expected: (FIXTURE_REFERENCE.answers["weather"] as Json)["weather_demand_signal"] },
        { id: "summary", method: "weather_summary", input: clone(inputs["weather_summary"]!) as Json, op: "summary", expected: (FIXTURE_REFERENCE.answers["weather"] as Json)["weather_summary"] },
      ]
      const snapshotExpected = {
        asOf: "2026-10-29T12:00:00Z",
        data: {
          title: "Weather in Synthetic",
          fields: [
            { label: "Place", value: "Synthetic" },
            { label: "Coordinates", value: "-33, 18" },
            { label: "Time zone", value: "Africa/Johannesburg" },
            { label: "Observed", value: "2026-10-29T12:00" },
            { label: "WMO code", value: "1" },
            { label: "Temperature", value: "21 °C" },
            { label: "Feels like", value: "20 °C" },
            { label: "Humidity", value: "50 %" },
            { label: "Precipitation", value: "0 mm" },
            { label: "Rain", value: "0 mm" },
            { label: "Cloud cover", value: "10 %" },
            { label: "Wind", value: "12 km/h" },
            { label: "Wind gusts", value: "20 km/h" },
            { label: "Source", value: "open-meteo" },
            { label: "Cache", value: "miss" },
            { label: "Attribution", value: "Weather data by Open-Meteo.com (CC BY 4.0)" },
          ],
        },
        trust: "untrusted",
      }
      const steps: Step[] = [
        ...cases.map((entry, index) => ({
          id: entry.id,
          door: index === 3 ? "tool" as const : "rpc" as const,
          ...(index === 3 ? { codemode: true } : {}),
          method: entry.method,
          input: entry.input,
        })),
        { id: "snapshot", door: "rpc", method: "weather_snapshot", input: clone(inputs["weather_snapshot"]!) },
        { id: "bad_current", door: "rpc", method: "weather_current", input: { location: "Synthetic", account: null, extra: null }, skipPermission: true },
        { id: "bad_days", door: "rpc", method: "weather_daily", input: { location: "Synthetic", days: 17 }, skipPermission: true },
        { id: "bad_snapshot", door: "rpc", method: "weather_snapshot", input: { location: "Synthetic", extra: null }, skipPermission: true },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "weather", steps)
      for (const entry of cases) {
        expect(canonical(expectSuccess(output.results[entry.id], entry.method)), `${entry.id} complete answer`).toBe(canonical(entry.expected))
      }
      expect(canonical(expectSuccess(output.results["snapshot"], "weather_snapshot"))).toBe(canonical(snapshotExpected))
      expectFailure(output.results["bad_current"], "INPUT_INVALID", "malformed current")
      expectFailure(output.results["bad_days"], "INPUT_INVALID", "out of range days")
      expectFailure(output.results["bad_snapshot"], "INPUT_INVALID", "malformed snapshot")
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, {}, "weather")
      assertFreshPermissions(events, steps, Object.fromEntries([
        ...cases.map((entry) => [entry.id, "allow"]),
        ["snapshot", "allow"],
      ]), "weather")
      assertOrderedTrace(events, steps, Object.fromEntries([
        ...cases.map((entry) => [entry.id, ["spawn", "stdin"]]),
        ["snapshot", ["spawn", "stdin"]],
      ]), "weather")
      assertAttemptBoundary(events, Object.fromEntries([
        ...cases.map((entry) => [entry.id, 1]),
        ["snapshot", 1],
      ]), "weather")
      const weatherExecutable = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "weather-signal", SYNTHETIC_TARGET, "weather-signal")
      const weatherEnv = (cwd: string) => expectedScrubEnv(cwd, join(scratch.cacheRoot, "weather"))
      for (const entry of cases) {
        const command = assertCommandTrace(events, entry.id, "weather-signal", (cwd) => expectedWeatherArgs(entry.op, entry.input, join(cwd, "empty.toml")), scratch.state, weatherEnv, "", weatherExecutable)
        expect(command.spawn["command"]).toBe(weatherExecutable)
        expect(command.stdin["data"]).toBe("")
      }
      const snapshotCommand = assertCommandTrace(events, "snapshot", "weather-signal", (cwd) => expectedWeatherArgs("current", clone(inputs["weather_snapshot"]!) as Json, join(cwd, "empty.toml")), scratch.state, weatherEnv, "", weatherExecutable)
      expect(snapshotCommand.spawn["command"]).toBe(weatherExecutable)
      expect(snapshotCommand.stdin["data"]).toBe("")
      assertNoCommands(events, ["bad_current", "bad_days", "bad_snapshot"], "weather")
      assertStepsLeaveTreesUnchanged(events, ["bad_current", "bad_days", "bad_snapshot"], "weather")
      const weatherTree = treeAt(events, "snapshot")
      assertExactProjectKeys(weatherTree["project"]!, ["notes.txt"], "weather")
      expect(weatherTree["state"]!["sibling/keeper.bin"]).toBeDefined()
      expect(weatherTree["cache"]!["sibling/keeper.bin"]).toBeDefined()
      expect(weatherTree["xdgData"]!["opencode/keeper.bin"]).toBeDefined()
      expect(canonical(captureState(scratch))).toBe(canonical(before))
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("all declared tools and RPC methods register and the remaining packed callbacks answer", () => {
    const scratch = createScratch()
    try {
      preloadNative(scratch)
      preloadSpeech(scratch)
      writeFileSync(join(scratch.project, "fixture-input.wav"), wav(0.1))
      const databasePath = join(scratch.xdgData, "opencode", "opencode.db")
      const schema = readFileSync(fileURLToPath(new URL("../fixtures/opencode-session-schema.sql", import.meta.url)), "utf8")
      const database = new DatabaseSync(databasePath, { enableForeignKeyConstraints: false })
      const now = Date.parse("2026-12-06T12:00:00Z")
      const insert = (table: string, row: Json) => {
        const keys = Object.keys(row)
        database.prepare(`insert into "${table}" (${keys.map((key) => `"${key}"`).join(", ")}) values (${keys.map(() => "?").join(", ")})`).run(...keys.map((key) => row[key] as string | number | null))
      }
      try {
        database.exec(schema)
        insert("project", { id: SYNTHETIC_PROJECT_ID, worktree: scratch.project, time_created: now, time_updated: now, sandboxes: "[]" })
        insert("session_v2", {
          id: "ses_fixture_1", project_id: SYNTHETIC_PROJECT_ID, parent_id: null, slug: "fixture", title: "Fixture session",
          cost: 0, tokens_input: 0, tokens_output: 0, tokens_reasoning: 0, tokens_cache_read: 0, tokens_cache_write: 0,
          time_created: now, time_updated: now + 1_000, time_busy: null, time_idle: null, time_archived: null,
          directory: scratch.project, version: "2.6.7", agent: "build", model: "{}",
        })
        insert("session_message", {
          id: "msg_fixture", session_id: "ses_fixture_1", type: "user", seq: 1, time_created: now, time_updated: now,
          data: JSON.stringify({ type: "user", time: { created: now }, text: "fixture message" }),
        })
        insert("session_part", {
          message_id: "msg_fixture", session_id: "ses_fixture_1", ordinal: 0, type: "tool", call_id: "call_fixture",
          time_created: now + 1_000, time_updated: now + 1_000,
          data: JSON.stringify({ type: "tool", name: "bash", state: { input: { command: "fixture command" }, content: [] } }),
        })
      } finally {
        database.close()
      }
      const inputs = FIXTURE_REFERENCE.inputs
      const steps: Step[] = [
        { id: "status", door: "rpc", method: "status", input: clone(inputs["status"]!) },
        { id: "diagnose", door: "rpc", method: "diagnose", input: clone(inputs["diagnose"]!) },
        { id: "sessions_grep", door: "rpc", method: "sessions_grep", input: clone(inputs["sessions_grep"]!) },
        { id: "time_now", door: "rpc", method: "time_now", input: clone(inputs["time_now"]!) },
        { id: "time_zones", door: "rpc", method: "time_zones", input: clone(inputs["time_zones"]!) },
        { id: "time_zone_info", door: "rpc", method: "time_zone_info", input: clone(inputs["time_zone_info"]!) },
        { id: "time_convert", door: "rpc", method: "time_convert", input: clone(inputs["time_convert"]!) },
        { id: "time_calendar", door: "rpc", method: "time_calendar", input: clone(inputs["time_calendar"]!) },
        { id: "time_add", door: "rpc", method: "time_add", input: clone(inputs["time_add"]!) },
        { id: "time_between", door: "rpc", method: "time_between", input: clone(inputs["time_between"]!) },
        { id: "time_format", door: "rpc", method: "time_format", input: clone(inputs["time_format"]!) },
        { id: "time_holidays", door: "rpc", method: "time_holidays", input: clone(inputs["time_holidays"]!) },
        { id: "time_business_days", door: "rpc", method: "time_business_days", input: clone(inputs["time_business_days"]!) },
        { id: "speech_transcribe", door: "rpc", method: "speech_transcribe", input: { path: "fixture-input.wav", language: "en" } },
      ]
      const beforeTrees = captureFullTrees(scratch)
      const beforeState = captureState(scratch)
      const output = runChild(scratch, "all-declared-methods", steps)
      const zone = (name: string) => {
        try {
          new Intl.DateTimeFormat("en", { timeZone: name })
          return /^(?:UTC|[A-Za-z_+-]+(?:\/[A-Za-z0-9_+-]+)+)$/u.test(name) ? name : null
        } catch {
          return null
        }
      }
      const snapshot = {
        timezone: "UTC",
        local_datetime: "2026-10-29T12:00:00+00:00",
        utc_datetime: "2026-10-29T12:00:00Z",
        display_datetime: "2026-10-29 12:00:00",
        utc_offset: "+00:00",
        utc_offset_seconds: 0,
        is_dst: false,
        abbreviation: "UTC",
        weekday: "Thursday",
        iso_week: 44,
        iso_year: 2026,
        day_of_year: 302,
        unix_epoch: 1_793_275_200,
      }
      const scope = createHash("sha256").update(JSON.stringify([SYNTHETIC_PROJECT_ID])).digest("hex")
      const speechAssets = syntheticSpeechAssets()
      const expectedStatus = {
        name: "utilities",
        version,
        host: {
          version: "2.6.7",
          range: "2.6.7",
          tested: [],
          note: "OpenCode 2.6.7 is the supported target for utilities, and has not been recorded as tested yet.",
        },
        state: "ready",
        accounts: [],
        unguardedAgents: [],
        nextStep: null,
      }
      const expectedDiagnose = {
        version,
        host: { version: "2.6.7", range: "2.6.7", tested: false },
        state: "ready",
        access: "ask-changes",
        stopgaps: [
          { tool: "utilities_sessions", deletedWhen: "OpenCode gives agents a session list or stats tool with outcome, cost and token fields." },
          { tool: "utilities_sessions_grep", deletedWhen: "OpenCode ships exact-text search over past sessions." },
        ],
        nextStep: "Nothing to do.",
        platform: { target: SYNTHETIC_TARGET, availability: "AVAILABLE" },
        modules: {
          weather: { availability: "AVAILABLE" },
          time: { availability: "AVAILABLE" },
          speech: { availability: "AVAILABLE" },
        },
        weather: {
          tier: "free",
          key: "none",
          attribution: "Weather data by Open-Meteo.com (CC BY 4.0)",
          next: "The free tier is for non-commercial use only and is rate-limited. For commercial use, add an API key: Run /connect and choose Open-Meteo.",
        },
        speech: {
          assets: speechAssets.map((asset) => ({ role: asset.role, name: asset.name, bytes: asset.bytes, state: "cached" })),
          voices: ["Bella", "Jasper", "Luna", "Bruno", "Rosie", "Hugo", "Kiki", "Leo"],
          preseeded: false,
          cacheDirectory: scratch.cacheRoot,
          outputDirectory: join(scratch.state, "speech", scope),
        },
        timers: { directory: join(scratch.state, "projects", scope, "timers"), due: 0 },
      }
      const expectedGrep = {
        query: "fixture",
        window: { from: Date.parse("2026-12-06T00:00:00Z"), to: Date.parse("2026-12-07T00:00:00Z") },
        scanned: 2,
        rows: [
          {
            session: "ses_fixture_1",
            title: "Fixture session",
            message: "msg_fixture",
            seq: 1,
            part: "tool",
            time: now + 1_000,
            tool: "bash",
            field: "input.command",
            snippet: "fixture command",
          },
          {
            session: "ses_fixture_1",
            title: "Fixture session",
            message: "msg_fixture",
            seq: 1,
            part: "user",
            time: now,
            field: "message.text",
            snippet: "fixture message",
          },
        ],
        more: false,
        truncated: false,
        trust: "untrusted",
      }
      const calendar = {
        date: "2026-10-29",
        weekday: "Thursday",
        weekday_number_from_monday: 4,
        iso_week: 44,
        iso_year: 2026,
        day_of_year: 302,
        days_in_month: 31,
        leap_year: false,
        quarter: 4,
      }
      const timeExpected: Readonly<Record<string, Json>> = {
        time_now: { generated_at_utc: "2026-10-29T12:00:00Z", format: "rfc3339", times: [snapshot], machine_timezone: zone(Intl.DateTimeFormat().resolvedOptions().timeZone) },
        time_zones: { region: "Europe", count: 2, timezones: ["UTC", "Europe/London"] },
        time_zone_info: { timezone: "Europe/London", current: { ...snapshot, timezone: "Europe/London" }, next_transition: null },
        time_convert: {
          input_datetime: "2026-10-29T12:00:00Z",
          from_timezone: "UTC",
          to_timezone: "Europe/London",
          source: snapshot,
          target: { ...snapshot, timezone: "Europe/London" },
        },
        time_calendar: calendar,
        time_add: {
          input: "2026-10-29",
          input_kind: "date",
          operation: "add",
          amount: 1,
          unit: "days",
          result: "2026-10-29",
          result_kind: "date",
          month_end_clamped: false,
        },
        time_between: {
          from: "2026-10-29",
          to: "2026-10-30",
          from_kind: "date",
          to_kind: "date",
          signed_seconds: 86_400,
          signed_minutes: 1_440,
          signed_hours: 24,
          signed_days: 1,
          signed_weeks: 0,
          direction: 1,
          absolute_seconds: 86_400,
        },
        time_format: {
          input: "2026-10-29T12:00:00Z",
          input_kind: "date",
          output_format: "rfc3339",
          formatted: "2026-10-29T12:00:00Z",
          timezone_present: false,
        },
        time_holidays: {
          date: "2026-10-29",
          country_code: "GB",
          country: "GB",
          region: "England",
          is_holiday: false,
          coverage: { source: "synthetic", start_year: 2000, end_year: 2030, runtime_network: false },
        },
        time_business_days: {
          from: "2026-10-29",
          to: "2026-10-30",
          inclusive: true,
          direction: 1,
          calendar_days: 1,
          business_days: 1,
          mode: "weekend_only",
          country_code: "GB",
          region: "England",
          skip_holidays: true,
          holidays_skipped: [],
          regional_holidays_not_skipped: [],
          coverage: null,
        },
      }
      expect(canonical(expectSuccess(output.results["status"], "status"))).toBe(canonical(expectedStatus))
      expect(canonical(expectSuccess(output.results["diagnose"], "diagnose"))).toBe(canonical(expectedDiagnose))
      expect(canonical(expectSuccess(output.results["sessions_grep"], "sessions_grep"))).toBe(canonical(expectedGrep))
      for (const [id, expected] of Object.entries(timeExpected)) {
        expect(canonical(expectSuccess(output.results[id], id)), `${id} complete answer`).toBe(canonical(expected))
      }
      expect(canonical(expectSuccess(output.results["speech_transcribe"], "speech_transcribe"))).toBe(canonical({
        text: "Fixture transcript.",
        language: "en",
        duration_secs: 0.1,
        segments: [{ start: 0, end: 0.1, text: "Fixture transcript." }],
      }))
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, {}, "all declared callbacks")
      assertFreshPermissions(events, steps, Object.fromEntries(steps.map((step) => [step.id, "allow"])), "all declared callbacks")
      const timeBase = (cwd: string): string[] => [
        "--output=json",
        `--config=${join(cwd, "empty.toml")}`,
        `--data-dir=${join(scratch.state, "projects", scope, "timers")}`,
      ]
      const timeCommands: Readonly<Record<string, (cwd: string) => string[]>> = {
        time_now: (cwd) => [...timeBase(cwd), "now", "--format=rfc3339", "--tz=UTC"],
        time_zones: (cwd) => [...timeBase(cwd), "tz", "list", "--region=Europe"],
        time_zone_info: (cwd) => [...timeBase(cwd), "tz", "info", "--", "Europe/London"],
        time_convert: (cwd) => [...timeBase(cwd), "convert", "--from=UTC", "--to=Europe/London", "--", "2026-10-29T12:00:00Z"],
        time_calendar: (cwd) => [...timeBase(cwd), "calendar", "--", "2026-10-29"],
        time_add: (cwd) => [...timeBase(cwd), "calc", "add", "--", "2026-10-29", "1", "days"],
        time_between: (cwd) => [...timeBase(cwd), "calc", "diff", "--", "2026-10-29", "2026-10-30"],
        time_format: (cwd) => [...timeBase(cwd), "format", "--output-format=rfc3339", "--", "2026-10-29T12:00:00Z"],
        time_holidays: (cwd) => [...timeBase(cwd), "holiday", "check", "--country=GB", "--", "2026-10-29"],
        time_business_days: (cwd) => [...timeBase(cwd), "biz", "between", "--country=GB", "--skip-holidays", "--", "2026-10-29", "2026-10-30"],
      }
      const timeKeep = join(scratch.cacheRoot, "native", SYNTHETIC_TAG, "time-keep", SYNTHETIC_TARGET, "time-keep")
      const engine = speechAssets.find((asset) => asset.role === "engine")!
      const engineCommand = join(scratch.cacheRoot, engine.sha256, engine.name)
      assertOrderedTrace(events, steps, Object.fromEntries([
        ...Object.keys(timeCommands).map((id) => [id, ["spawn", "stdin"]]),
        ["speech_transcribe", ["spawn", "stdin"]],
      ]), "all declared callbacks")
      assertAttemptBoundary(events, Object.fromEntries([
        ...Object.keys(timeCommands).map((id) => [id, 1]),
        ["speech_transcribe", 1],
      ]), "all declared callbacks")
      for (const [id, args] of Object.entries(timeCommands)) {
        assertCommandTrace(events, id, "time-keep", args, scratch.state, undefined, "", timeKeep)
      }
      assertCommandTrace(events, "speech_transcribe", engine.name, () => [], scratch.state, undefined, (data, cwd) => assertTranscribeStdinPayload(data, scratch, cwd), engineCommand)
      assertNoCommands(events, ["status", "diagnose", "sessions_grep"], "all declared callbacks")
      assertStepsLeaveTreesUnchanged(events, steps.map((step) => step.id), "all declared callbacks")
      expect(canonical(captureFullTrees(scratch))).toBe(canonical(beforeTrees))
      expect(canonical(captureState(scratch))).toBe(canonical(beforeState))
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)

  test("sessions pages two nonempty distinguishable cursor pages, preserves the time filter, rejects foreign owner and continues after restart", () => {
    const scratch = createScratch()
    try {
      const rows = sourceRows(scratch)
      writeCorpus(scratch, rows)
      const input = clone(FIXTURE_REFERENCE.inputs["sessions"]!) as Json
      const from = Date.parse("2026-12-06T00:00:00Z")
      const to = Date.parse("2026-12-07T00:00:00Z")
      const owner = `${SYNTHETIC_PROJECT_ID}:${scratch.project}`
      const cursorAt = (offset: number, cursorOwner = owner) => Buffer.from(JSON.stringify({ v: 1, owner: cursorOwner, offset })).toString("base64url")
      const sessionRequest = (cursor?: string) => ({
        limit: 100,
        order: "desc",
        directory: scratch.project,
        project: SYNTHETIC_PROJECT_ID,
        ...(cursor === undefined ? {} : { cursor }),
      })
      const expectedSessions = {
        window: { from, to },
        totals: {
          sessions: 2,
          subagents: 1,
          cost: 0.0579,
          unknownCost: 0,
          unknownTokens: 0,
          tokens: { input: 300, output: 120, reasoning: 15, cache: { read: 30, write: 6 } },
        },
        rows: [
          {
            id: "ses_fixture_1",
            title: "Fixture session one",
            project: SYNTHETIC_PROJECT_ID,
            agent: "build",
            model: "synthetic/fixture-model",
            outcome: "succeeded",
            cost: 0.0123,
            tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } },
            created: SYNTHETIC_NOW_MS - 300_000,
            updated: SYNTHETIC_NOW_MS - 120_000,
            directory: scratch.project,
          },
          {
            id: "ses_fixture_2",
            title: "Fixture session two",
            parent: "ses_fixture_1",
            project: SYNTHETIC_PROJECT_ID,
            agent: "build",
            model: "synthetic/fixture-model",
            outcome: "succeeded",
            cost: 0.0456,
            tokens: { input: 200, output: 80, reasoning: 10, cache: { read: 20, write: 4 } },
            created: SYNTHETIC_NOW_MS - 240_000,
            updated: SYNTHETIC_NOW_MS - 60_000,
            directory: scratch.project,
          },
        ],
        more: false,
        trust: "untrusted",
      }
      const snapshotAsOf = new Date(SYNTHETIC_NOW_MS).toISOString()
      const expectedSnapshot = {
        asOf: snapshotAsOf,
        data: {
          columns: SESSION_COLUMNS,
          rows: [
            {
              id: "ses_fixture_1",
              title: "Fixture session one",
              parent: null,
              project: SYNTHETIC_PROJECT_ID,
              agent: "build",
              model: "synthetic/fixture-model",
              outcome: "succeeded",
              cost: 0.0123,
              tokens_input: 100,
              tokens_output: 40,
              tokens_reasoning: 5,
              tokens_cache_read: 10,
              tokens_cache_write: 2,
              created: SYNTHETIC_NOW_MS - 300_000,
              updated: SYNTHETIC_NOW_MS - 120_000,
              archived: null,
              directory: scratch.project,
            },
            {
              id: "ses_fixture_2",
              title: "Fixture session two",
              parent: "ses_fixture_1",
              project: SYNTHETIC_PROJECT_ID,
              agent: "build",
              model: "synthetic/fixture-model",
              outcome: "succeeded",
              cost: 0.0456,
              tokens_input: 200,
              tokens_output: 80,
              tokens_reasoning: 10,
              tokens_cache_read: 20,
              tokens_cache_write: 4,
              created: SYNTHETIC_NOW_MS - 240_000,
              updated: SYNTHETIC_NOW_MS - 60_000,
              archived: null,
              directory: scratch.project,
            },
          ],
          asOf: snapshotAsOf,
          rowCount: 2,
          truncated: false,
        },
        trust: "untrusted",
      }
      const steps: Step[] = [
        { id: "sessions", door: "rpc", method: "sessions", input },
        { id: "snapshot", door: "rpc", method: "sessions_snapshot", input: {} },
        { id: "bad_sessions", door: "rpc", method: "sessions", input: { window: { days: 0 } }, skipPermission: true },
        { id: "wrong_directory", door: "rpc", method: "sessions", input: { directory: join(scratch.root, "other") } },
        { id: "wrong_project", door: "rpc", method: "sessions", input: { project: "project-other" } },
      ]
      const before = captureState(scratch)
      const output = runChild(scratch, "sessions", steps)
      expect(canonical(expectSuccess(output.results["sessions"], "sessions"))).toBe(canonical(expectedSessions))
      expect(canonical(expectSuccess(output.results["snapshot"], "sessions_snapshot"))).toBe(canonical(expectedSnapshot))
      expectFailure(output.results["bad_sessions"], "INPUT_INVALID", "invalid sessions window")
      expectFailure(output.results["wrong_directory"], "PERMISSION_DENIED", "foreign directory")
      expectFailure(output.results["wrong_project"], "PERMISSION_DENIED", "foreign project")
      const events = readTrace(scratch.tracePath)
      assertExactRequests(events, steps, {}, "sessions")
      const sessionDecisions = {
        sessions: "allow",
        snapshot: "allow",
        wrong_directory: "allow",
        wrong_project: "allow",
      }
      assertFreshPermissions(events, steps, sessionDecisions, "sessions")
      assertOrderedTrace(events, steps, {
        sessions: ["sourceList", "sourceList", "sourceList"],
        snapshot: ["sourceList", "sourceList", "sourceList"],
      }, "sessions")
      assertAttemptBoundary(events, { sessions: 0, snapshot: 0 }, "sessions")
      assertNoCommands(events, ["sessions", "snapshot", "bad_sessions", "wrong_directory", "wrong_project"], "sessions")
      assertStepsLeaveTreesUnchanged(events, ["sessions", "snapshot", "bad_sessions", "wrong_directory", "wrong_project"], "sessions")
      const sourceCalls = events.filter((event) => event.kind === "sourceList")
      const sessionCalls = sourceCalls.filter((event) => event["step"] === "sessions")
      const snapshotCalls = sourceCalls.filter((event) => event["step"] === "snapshot")
      const baseRequest = { limit: 100, order: "desc", directory: scratch.project, project: SYNTHETIC_PROJECT_ID }
      const tokens = assertSessionCursorProof(output.results["sessions"], sessionCalls, ["ses_fixture_1", "ses_fixture_2"], baseRequest, owner, "sessions")
      expect(assertSessionCursorProof(output.results["snapshot"], snapshotCalls, ["ses_fixture_1", "ses_fixture_2"], baseRequest, owner, "sessions snapshot")).toEqual(tokens)
      const finalCursorFile = join(scratch.root, "final-cursor.txt")
      expect(existsSync(finalCursorFile)).toBe(true)
      expect(readFileSync(finalCursorFile, "utf8").trim()).toBe(tokens[1])
      expect(canonical(captureState(scratch))).toBe(canonical(before))
      const changedSessionPermission = structuredClone(events)
      const sessionPermission = changedSessionPermission.find((event) => event.kind === "permission" && event["step"] === "sessions")!
      ;(sessionPermission["metadata"] as Json)["input"]["limit"] = 99
      expect(() => assertFreshPermissions(changedSessionPermission, steps, sessionDecisions, "sessions changed permission metadata")).toThrow()
      const prematureSource = structuredClone(events)
      const sessionRequestIndex = prematureSource.findIndex((event) => event.kind === "request" && event["step"] === "sessions")
      const sessionPermissionIndex = prematureSource.findIndex((event) => event.kind === "permission" && event["step"] === "sessions")
      const sourceIndex = prematureSource.findIndex((event, index) => index > sessionRequestIndex && event.kind === "sourceList")
      expect(sourceIndex).toBeGreaterThan(sessionPermissionIndex)
      const [prematureSourceEvent] = prematureSource.splice(sourceIndex, 1)
      prematureSource.splice(sessionPermissionIndex, 0, prematureSourceEvent!)
      expect(prematureSource.filter((event) => event.kind === "sourceList")).toHaveLength(sourceCalls.length)
      expect(() => assertOrderedTrace(prematureSource, steps, {
        sessions: ["sourceList", "sourceList", "sourceList"],
        snapshot: ["sourceList", "sourceList", "sourceList"],
      }, "sessions premature source")).toThrow()
      expect(() => assertSourceChronology(prematureSource, [{
        step: "sessions", input: baseRequest, resumedCursor: null, effectiveCursor: null,
      }, {
        step: "sessions", input: { ...baseRequest, cursor: tokens[0] }, resumedCursor: null, effectiveCursor: tokens[0],
      }, {
        step: "sessions", input: { ...baseRequest, cursor: tokens[1] }, resumedCursor: null, effectiveCursor: tokens[1],
      }, {
        step: "snapshot", input: baseRequest, resumedCursor: null, effectiveCursor: null,
      }, {
        step: "snapshot", input: { ...baseRequest, cursor: tokens[0] }, resumedCursor: null, effectiveCursor: tokens[0],
      }, {
        step: "snapshot", input: { ...baseRequest, cursor: tokens[1] }, resumedCursor: null, effectiveCursor: tokens[1],
      }, {
        step: "empty_after_final", input: baseRequest, resumedCursor: cursorAt(2), effectiveCursor: cursorAt(2),
      }, {
        step: "empty_after_final", input: { ...baseRequest, cursor: cursorAt(3) }, resumedCursor: null, effectiveCursor: cursorAt(3),
      }, {
        step: "added_after_final", input: baseRequest, resumedCursor: cursorAt(3), effectiveCursor: cursorAt(3),
      }, {
        step: "added_after_final", input: { ...baseRequest, cursor: cursorAt(4) }, resumedCursor: null, effectiveCursor: cursorAt(4),
      }, {
        step: "wrong_owner_cursor", input: baseRequest, resumedCursor: cursorAt(2, `${SYNTHETIC_PROJECT_ID}:/wrong`), effectiveCursor: cursorAt(2, `${SYNTHETIC_PROJECT_ID}:/wrong`),
      }, {
        step: "foreign_row", input: baseRequest, resumedCursor: null, effectiveCursor: null,
      }], "sessions premature source")).toThrow()
      const duplicateCursorCalls = structuredClone(sessionCalls)
      duplicateCursorCalls[2]!["input"]["cursor"] = tokens[0]
      expect(duplicateCursorCalls).toHaveLength(sessionCalls.length)
      expect(() => assertSessionCursorProof(output.results["sessions"], duplicateCursorCalls, ["ses_fixture_1", "ses_fixture_2"], baseRequest, owner, "sessions duplicate cursor")).toThrow()
      const emptyCursorCalls = structuredClone(sessionCalls)
      emptyCursorCalls[1]!["input"]["cursor"] = ""
      expect(() => assertSessionCursorProof(output.results["sessions"], emptyCursorCalls, ["ses_fixture_1", "ses_fixture_2"], baseRequest, owner, "sessions empty cursor")).toThrow()
      const wrongOwnerCursorCalls = structuredClone(sessionCalls)
      wrongOwnerCursorCalls[1]!["input"]["cursor"] = cursorAt(1, `${SYNTHETIC_PROJECT_ID}:/wrong`)
      expect(() => assertSessionCursorProof(output.results["sessions"], wrongOwnerCursorCalls, ["ses_fixture_1", "ses_fixture_2"], baseRequest, owner, "sessions wrong owner cursor")).toThrow()
      const lostIdResult = structuredClone(output.results["sessions"]) as ChildResult
      lostIdResult.value.rows[1].id = "ses_lost_id"
      expect(lostIdResult.value.rows).toHaveLength(2)
      expect(() => assertSessionCursorProof(lostIdResult, sessionCalls, ["ses_fixture_1", "ses_fixture_2"], baseRequest, owner, "sessions lost id")).toThrow()

      const outsideWindow = {
        ...rows[0]!,
        id: "ses_outside_window",
        title: "Outside window",
        time: { created: SYNTHETIC_NOW_MS - 30 * 86_400_000, updated: SYNTHETIC_NOW_MS - 30 * 86_400_000 },
      }
      writeCorpus(scratch, [...rows, outsideWindow])
      const continueSteps: Step[] = [{ id: "empty_after_final", door: "rpc", method: "sessions", input }]
      const offset1 = readTrace(scratch.tracePath).length
      const empty = runChild(scratch, "sessions-empty-restart", continueSteps, {
        corpusPath: join(scratch.root, "sessions.json"),
        resumeCursorFile: finalCursorFile,
        finalCursorFile,
        pageSize: 1,
        owner: { project: SYNTHETIC_PROJECT_ID, directory: scratch.project },
      })
      expect(canonical(expectSuccess(empty.results["empty_after_final"], "empty continuation"))).toBe(canonical({
        window: { from, to },
        totals: {
          sessions: 0,
          subagents: 0,
          cost: 0,
          unknownCost: 0,
          unknownTokens: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
        },
        rows: [],
        more: false,
        trust: "untrusted",
      }))
      const emptyEvents = readTrace(scratch.tracePath).slice(offset1)
      assertExactRequests(emptyEvents, continueSteps, {}, "sessions empty restart")
      assertFreshPermissions(emptyEvents, continueSteps, { empty_after_final: "allow" }, "sessions empty restart")
      assertOrderedTrace(emptyEvents, continueSteps, { empty_after_final: ["sourceList", "sourceList"] }, "sessions empty restart")
      assertAttemptBoundary(emptyEvents, {}, "sessions empty restart")
      assertNoCommands(emptyEvents, ["empty_after_final"], "sessions empty restart")
      assertStepsLeaveTreesUnchanged(emptyEvents, ["empty_after_final"], "sessions empty restart")
      const emptySourceCalls = emptyEvents.filter((event) => event.kind === "sourceList")
      expect(emptySourceCalls.map((event) => ({
        step: event["step"],
        input: event["input"],
        resumedCursor: event["resumedCursor"],
        effectiveCursor: event["effectiveCursor"],
      }))).toEqual([
        { step: "empty_after_final", input: sessionRequest(), resumedCursor: cursorAt(2), effectiveCursor: cursorAt(2) },
        { step: "empty_after_final", input: sessionRequest(cursorAt(3)), resumedCursor: null, effectiveCursor: cursorAt(3) },
      ])
      const finalAfterEmpty = readFileSync(finalCursorFile, "utf8").trim()
      expect(finalAfterEmpty).not.toBe(tokens[1])
      expect(JSON.parse(Buffer.from(finalAfterEmpty, "base64url").toString("utf8"))).toEqual({ v: 1, owner, offset: 3 })

      const added = {
        id: "ses_fixture_3",
        title: "Fixture session three",
        projectID: SYNTHETIC_PROJECT_ID,
        agent: "build",
        model: { id: "fixture-model", providerID: "synthetic" },
        cost: 0.01,
        tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 2, write: 1 } },
        outcome: "succeeded",
        time: { created: SYNTHETIC_NOW_MS - 30_000, updated: SYNTHETIC_NOW_MS - 10_000 },
        location: { directory: scratch.project },
      }
      writeCorpus(scratch, [...rows, outsideWindow, added])
      const addedSteps: Step[] = [{ id: "added_after_final", door: "rpc", method: "sessions", input }]
      const offset2 = readTrace(scratch.tracePath).length
      const continued = runChild(scratch, "sessions-added-restart", addedSteps, {
        corpusPath: join(scratch.root, "sessions.json"),
        resumeCursorFile: finalCursorFile,
        finalCursorFile,
        pageSize: 1,
        owner: { project: SYNTHETIC_PROJECT_ID, directory: scratch.project },
      })
      const continuedValue = expectSuccess(continued.results["added_after_final"], "newly added row continuation")
      expect(canonical(continuedValue)).toBe(canonical({
        window: { from, to },
        totals: {
          sessions: 1,
          subagents: 0,
          cost: 0.01,
          unknownCost: 0,
          unknownTokens: 0,
          tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 2, write: 1 } },
        },
        rows: [
          {
            id: "ses_fixture_3",
            title: "Fixture session three",
            project: SYNTHETIC_PROJECT_ID,
            agent: "build",
            model: "synthetic/fixture-model",
            outcome: "succeeded",
            cost: 0.01,
            tokens: { input: 10, output: 5, reasoning: 1, cache: { read: 2, write: 1 } },
            created: SYNTHETIC_NOW_MS - 30_000,
            updated: SYNTHETIC_NOW_MS - 10_000,
            directory: scratch.project,
          },
        ],
        more: false,
        trust: "untrusted",
      }))
      const addedEvents = readTrace(scratch.tracePath).slice(offset2)
      assertExactRequests(addedEvents, addedSteps, {}, "sessions added restart")
      assertFreshPermissions(addedEvents, addedSteps, { added_after_final: "allow" }, "sessions added restart")
      assertOrderedTrace(addedEvents, addedSteps, { added_after_final: ["sourceList", "sourceList"] }, "sessions added restart")
      assertAttemptBoundary(addedEvents, {}, "sessions added restart")
      assertNoCommands(addedEvents, ["added_after_final"], "sessions added restart")
      assertStepsLeaveTreesUnchanged(addedEvents, ["added_after_final"], "sessions added restart")
      const addedSourceCalls = addedEvents.filter((event) => event.kind === "sourceList")
      expect(addedSourceCalls.map((event) => ({
        step: event["step"],
        input: event["input"],
        resumedCursor: event["resumedCursor"],
        effectiveCursor: event["effectiveCursor"],
      }))).toEqual([
        { step: "added_after_final", input: sessionRequest(), resumedCursor: cursorAt(3), effectiveCursor: cursorAt(3) },
        { step: "added_after_final", input: sessionRequest(cursorAt(4)), resumedCursor: null, effectiveCursor: cursorAt(4) },
      ])
      const newToken = readFileSync(finalCursorFile, "utf8").trim()
      expect(newToken).not.toBe(finalAfterEmpty)
      expect(JSON.parse(Buffer.from(newToken, "base64url").toString("utf8"))).toEqual({ v: 1, owner, offset: 4 })

      const wrongOwnerFile = join(scratch.root, "wrong-owner-cursor.txt")
      const wrongOwnerToken = cursorAt(2, `${SYNTHETIC_PROJECT_ID}:/wrong`)
      writeFileSync(wrongOwnerFile, `${wrongOwnerToken}\n`)
      const wrongSteps: Step[] = [{ id: "wrong_owner_cursor", door: "rpc", method: "sessions", input: {} }]
      const offset3 = readTrace(scratch.tracePath).length
      const wrong = runChild(scratch, "sessions-wrong-owner", wrongSteps, {
        corpusPath: join(scratch.root, "sessions.json"),
        resumeCursorFile: wrongOwnerFile,
        pageSize: 1,
        owner: { project: SYNTHETIC_PROJECT_ID, directory: scratch.project },
      })
      const wrongRefusal = expectFailure(wrong.results["wrong_owner_cursor"], "UNAVAILABLE", "wrong owner cursor")
      expect(wrongRefusal.message).toContain("OPERATION_FAILED")
      const wrongEvents = readTrace(scratch.tracePath).slice(offset3)
      assertExactRequests(wrongEvents, wrongSteps, {}, "sessions wrong owner")
      assertFreshPermissions(wrongEvents, wrongSteps, { wrong_owner_cursor: "allow" }, "sessions wrong owner")
      assertOrderedTrace(wrongEvents, wrongSteps, { wrong_owner_cursor: ["sourceList"] }, "sessions wrong owner")
      assertAttemptBoundary(wrongEvents, {}, "sessions wrong owner")
      assertNoCommands(wrongEvents, ["wrong_owner_cursor"], "sessions wrong owner")
      assertStepsLeaveTreesUnchanged(wrongEvents, ["wrong_owner_cursor"], "sessions wrong owner")
      expect(wrongEvents.filter((event) => event.kind === "sourceList")).toHaveLength(1)

      const foreignRow = {
        ...rows[0]!,
        id: "ses_foreign_owner",
        projectID: "project-other",
        location: { directory: "/other" },
      }
      writeCorpus(scratch, [foreignRow])
      const foreignSteps: Step[] = [{ id: "foreign_row", door: "rpc", method: "sessions", input: {} }]
      const offset4 = readTrace(scratch.tracePath).length
      const foreign = runChild(scratch, "sessions-foreign-row", foreignSteps, {
        corpusPath: join(scratch.root, "sessions.json"),
        pageSize: 1,
        owner: { project: SYNTHETIC_PROJECT_ID, directory: scratch.project },
      })
      expectFailure(foreign.results["foreign_row"], "PERMISSION_DENIED", "foreign session row")
      const foreignEvents = readTrace(scratch.tracePath).slice(offset4)
      assertExactRequests(foreignEvents, foreignSteps, {}, "sessions foreign row")
      assertFreshPermissions(foreignEvents, foreignSteps, { foreign_row: "allow" }, "sessions foreign row")
      assertOrderedTrace(foreignEvents, foreignSteps, { foreign_row: ["sourceList"] }, "sessions foreign row")
      assertAttemptBoundary(foreignEvents, {}, "sessions foreign row")
      assertNoCommands(foreignEvents, ["foreign_row"], "sessions foreign row")
      assertStepsLeaveTreesUnchanged(foreignEvents, ["foreign_row"], "sessions foreign row")
      expect(foreignEvents.filter((event) => event.kind === "sourceList")).toHaveLength(1)

      const allEvents = readTrace(scratch.tracePath)
      const expectedSourceCalls = [
        ...Array.from({ length: 2 }, () => [
          { step: "sessions", input: sessionRequest(), resumedCursor: null, effectiveCursor: null },
          { step: "sessions", input: sessionRequest(cursorAt(1)), resumedCursor: null, effectiveCursor: cursorAt(1) },
          { step: "sessions", input: sessionRequest(cursorAt(2)), resumedCursor: null, effectiveCursor: cursorAt(2) },
        ]).flat().map((entry, index) => ({ ...entry, step: index < 3 ? "sessions" : "snapshot" })),
        { step: "empty_after_final", input: sessionRequest(), resumedCursor: cursorAt(2), effectiveCursor: cursorAt(2) },
        { step: "empty_after_final", input: sessionRequest(cursorAt(3)), resumedCursor: null, effectiveCursor: cursorAt(3) },
        { step: "added_after_final", input: sessionRequest(), resumedCursor: cursorAt(3), effectiveCursor: cursorAt(3) },
        { step: "added_after_final", input: sessionRequest(cursorAt(4)), resumedCursor: null, effectiveCursor: cursorAt(4) },
        { step: "wrong_owner_cursor", input: sessionRequest(), resumedCursor: wrongOwnerToken, effectiveCursor: wrongOwnerToken },
        { step: "foreign_row", input: sessionRequest(), resumedCursor: null, effectiveCursor: null },
      ]
      assertSourceChronology(allEvents, expectedSourceCalls, "sessions")
    } finally {
      rmSync(scratch.root, { recursive: true, force: true })
    }
  }, 60_000)
})

describe("scoped Utilities #236 negative controls", () => {
  test("assertion helpers fail on wrong result, account, permission, state, rejection and attempt count", () => {
    const method = "timer_set"
    const expectedEffect = clone((FIXTURE_REFERENCE.expectedEffects as Json)[method])
    expect(canonical(expectedEffect)).toBe(canonical((FIXTURE_REFERENCE.expectedEffects as Json)[method]))
    assertEffectMatchesFixture(expectedEffect, method)
    expect(() => assertEffectMatchesFixture({ ...expectedEffect, account: "other" }, method)).toThrow()
    expect(() => assertEffectMatchesFixture({ ...expectedEffect, operation: "time-keep.timer.delete" }, method)).toThrow()
    expect(() => assertEffectMatchesFixture({ ...expectedEffect, target: "another-timer" }, method)).toThrow()
    const missingAfter = clone(expectedEffect)
    delete missingAfter.state.after
    expect(() => assertEffectMatchesFixture(missingAfter, method)).toThrow()
    const doubledAfter = clone(expectedEffect)
    doubledAfter.state.after.remaining_seconds = 999
    expect(() => assertEffectMatchesFixture(doubledAfter, method)).toThrow()
    expect(() => assertEffectMatchesFixture({ ...expectedEffect, state: { ...expectedEffect.state, before: expectedEffect.state.after } }, method)).toThrow()
    expect(() => assertEffectMatchesFixture(expectedEffect, "timer_delete")).toThrow()

    const planValue = { planId: "plan-1", ...(clone((FIXTURE_REFERENCE.answers as Json)["plans"]["plan_timer_set"]) as Json) }
    const okPlan = { ok: true, value: planValue }
    expect(expectPlan(okPlan as ChildResult, "plan_timer_set")).toBe("plan-1")
    expect(() => expectPlan({ ok: true, value: { ...planValue, changes: ["wrong"] } } as ChildResult, "plan_timer_set")).toThrow()
    expect(() => expectPlan({ ok: true, value: { ...planValue, planId: "" } } as ChildResult, "plan_timer_set")).toThrow()
    expectSuccess({ ok: true, value: { output: SYNTHETIC_TIMERS.created, trust: "untrusted" } } as ChildResult, "ok")
    expect(() => expectFailure({ ok: true, value: {} } as ChildResult, "INPUT_INVALID", "wrong rejection")).toThrow()
    expect(() => expectFailure({ ok: false, code: "UNAVAILABLE", message: "wrong" } as ChildResult, "INPUT_INVALID", "wrong rejection code")).toThrow()
    expect(() => expectSuccess({ ok: false, code: "UNAVAILABLE", message: "failed" } as ChildResult, "wrong success")).toThrow()

    const steps: Step[] = [
      { id: "plan", door: "rpc", method: "plan_timer_set", input: clone(FIXTURE_REFERENCE.inputs["plan_timer_set"]!) },
      { id: "deny", door: "rpc", method: "timer_set", planFrom: "plan", ask: "deny" },
      { id: "approve", door: "rpc", method: "timer_set", planFrom: "plan", ask: "approve" },
    ]
    const decisions = { plan: "allow", deny: "deny", approve: "approve" }
    const planIds = { plan: "plan-1" }
    const requests = expectedRequests(steps, planIds)
    const permissionEvent = (step: Step): TraceEvent => {
      const event = expectedPermissionEvent(step, planIds, decisions) as Json
      ;(event["source"] as Json)["id"] = "rpc:00000000-0000-4000-8000-000000000000"
      return event as TraceEvent
    }
    const validEvents: TraceEvent[] = [
      { kind: "tree", step: null, tree: {} },
      { ...requests[0]!, kind: "request" },
      permissionEvent(steps[0]!),
      { kind: "result", step: "plan", ok: true, code: null },
      { kind: "tree", step: "plan", tree: {} },
      { ...requests[1]!, kind: "request" },
      permissionEvent(steps[1]!),
      { kind: "result", step: "deny", ok: false, code: "PERMISSION_DENIED" },
      { kind: "tree", step: "deny", tree: {} },
      { ...requests[2]!, kind: "request" },
      permissionEvent(steps[2]!),
      { kind: "spawn", program: "time-keep", args: ["timer", "set"], command: "time-keep", cwd: "/tmp", env: {} },
      { kind: "stdin", program: "time-keep", data: "" },
      { kind: "result", step: "approve", ok: true, code: null },
      { kind: "tree", step: "approve", tree: {} },
    ]
    const validEffects = { approve: ["spawn", "stdin"] }
    assertExactRequests(validEvents, steps, planIds, "negative baseline")
    assertFreshPermissions(validEvents, steps, decisions, "negative baseline", planIds)
    assertOrderedTrace(validEvents, steps, validEffects, "negative baseline")
    assertAttemptBoundary(validEvents, { plan: 0, deny: 0, approve: 1 }, "negative baseline")
    expect(() => assertExactRequests(validEvents.filter((event) => !(event.kind === "request" && event["step"] === "deny")), steps, planIds, "missing request")).toThrow()
    expect(() => assertExactRequests(validEvents.map((event) => event.kind === "request" ? { ...event, input: { ...(event["input"] as Json), account: null } } : event), steps, planIds, "changed input")).toThrow()
    expect(() => assertFreshPermissions(validEvents.map((event) => event.kind === "permission" && event["step"] === "approve" ? { ...event, decision: "deny" } : event), steps, decisions, "wrong permission decision", planIds)).toThrow()
    expect(() => assertFreshPermissions(validEvents.map((event) => event.kind === "permission" && event["step"] === "approve" ? { ...event, resources: ["other:time.timers.write"] } : event), steps, decisions, "wrong permission resource", planIds)).toThrow()
    expect(() => assertFreshPermissions(validEvents.map((event) => event.kind === "permission" && event["step"] === "approve" ? { ...event, metadata: { ...(event["metadata"] as Json), input: { ...((event["metadata"] as Json)["input"] as Json), planId: "changed" } } } : event), steps, decisions, "wrong permission metadata input", planIds)).toThrow()
    const spawnPlacedBeforeApproval = structuredClone(validEvents)
    const approvalPermissionIndex = spawnPlacedBeforeApproval.findIndex((event) => event.kind === "permission" && event["step"] === "approve")
    const spawnIndex = spawnPlacedBeforeApproval.findIndex((event) => event.kind === "spawn")
    const [movedSpawn] = spawnPlacedBeforeApproval.splice(spawnIndex, 1)
    spawnPlacedBeforeApproval.splice(approvalPermissionIndex, 0, movedSpawn!)
    expect(spawnPlacedBeforeApproval.filter((event) => event.kind === "spawn")).toHaveLength(1)
    expect(() => assertAttemptBoundary(spawnPlacedBeforeApproval, { plan: 0, deny: 0, approve: 1 }, "dispatch before approval")).toThrow()
    expect(() => assertOrderedTrace(spawnPlacedBeforeApproval, steps, validEffects, "dispatch before approval")).toThrow()
    const doubledAttempts = structuredClone(validEvents)
    const resultIndex = doubledAttempts.findIndex((event) => event.kind === "result" && event["step"] === "approve")
    doubledAttempts.splice(resultIndex, 0, { kind: "spawn", program: "time-keep", args: [], command: "time-keep", cwd: "/tmp", env: {} })
    expect(() => assertAttemptBoundary(doubledAttempts, { plan: 0, deny: 0, approve: 1 }, "doubled attempt")).toThrow()
    expect(() => assertAttemptBoundary(validEvents, { plan: 0, deny: 0, approve: 0 }, "missing expected attempt")).toThrow()
    expect(() => assertAttemptBoundary(validEvents, { plan: 0, deny: 0, approve: 2 }, "missing actual attempt count")).toThrow()
    expect(() => assertFreshPermissions(validEvents.filter((event) => !(event.kind === "permission" && event["step"] === "approve")), steps, decisions, "missing approval", planIds)).toThrow()

    const scratchA = createScratch()
    const scratchB = createScratch()
    try {
      seedTimers(scratchA, [SYNTHETIC_TIMERS.existing])
      const treeA = captureFullTrees(scratchA)
      seedTimers(scratchB, [SYNTHETIC_TIMERS.existing, SYNTHETIC_TIMERS.existing])
      expect(() => captureTimers(scratchB)).toThrow(/duplicate timer names/u)
      const treeB = captureFullTrees(scratchB)
      expect(canonical(treeA)).not.toBe(canonical(treeB))
      writeFileSync(join(scratchA.project, "notes.txt"), "changed non-wav file\n")
      const treeC = captureFullTrees(scratchA)
      expect(canonical(treeC)).not.toBe(canonical(treeA))
      writeFileSync(join(scratchA.state, "sibling", "new.bin"), "new state file\n")
      const treeD = captureFullTrees(scratchA)
      expect(canonical(treeD)).not.toBe(canonical(treeC))
      const changedTreeTrace: TraceEvent[] = [
        { kind: "tree", step: null, tree: { state: {}, project: {}, cache: {} } },
        { kind: "tree", step: "commit", tree: { state: { extra: true }, project: {}, cache: {} } },
      ]
      expect(() => assertStepsLeaveTreesUnchanged(changedTreeTrace, ["commit"], "negative tree")).toThrow()
    } finally {
      rmSync(scratchA.root, { recursive: true, force: true })
      rmSync(scratchB.root, { recursive: true, force: true })
    }
  })
})
