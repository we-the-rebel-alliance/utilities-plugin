// One fresh process that loads the byte-checked packed Utilities plugin and registers it through the pinned
// plugin-contract trusted host callback with a persistent SQLite execution journal. It records every door request
// before validation, every permission assertion, every spawn/fetch attempt before dispatch and every result, then
// exits. A second process in the same scratch opens the same journal and files to prove replay and cursor continuation.
// Usage: node test/support/utilities-236-host.mjs <config.json>
import { appendFileSync, existsSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createHash } from "node:crypto"
import { createRequire, registerHooks, syncBuiltinESMExports } from "node:module"
import { basename, join } from "node:path"
import { pathToFileURL } from "node:url"

// The packed bundle imports bun:sqlite only for sessions_grep. Under this Node harness, resolve that host built-in to
// the same read-only SQLite interface over node:sqlite, so the packed callback runs against the synthetic database.
const bunSqliteSource = `import { DatabaseSync } from "node:sqlite"
export class Database {
  constructor(path, options = {}) {
    this.inner = new DatabaseSync(path, { readOnly: options.readonly === true, enableForeignKeyConstraints: false })
  }
  exec(sql) { return this.inner.exec(sql) }
  prepare(sql) {
    const statement = this.inner.prepare(sql)
    return { all: (...parameters) => statement.all(...parameters) }
  }
  close() { return this.inner.close() }
}`
const bunSqliteUrl = `data:text/javascript,${encodeURIComponent(bunSqliteSource)}`
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "bun:sqlite") return { url: bunSqliteUrl, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})

const configPath = process.argv[2]
if (configPath === undefined) throw new Error("usage: node test/support/utilities-236-host.mjs <config.json>")
const config = JSON.parse(readFileSync(configPath, "utf8"))
const { entry, journalPath, tracePath, outputPath, releaseFiles = {}, sessions: sessionConfig, steps, crash } = config
const fixedNow = config.now

// Deterministic handler clocks, including snapshot asOf and session windows.
if (typeof fixedNow === "number") Date.now = () => fixedNow

const record = (event) => appendFileSync(tracePath, `${JSON.stringify(event)}\n`)
const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value))

function snapshotTree(root, skip = []) {
  const out = {}
  if (typeof root !== "string" || !existsSync(root)) return out
  const visit = (relative) => {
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
      out[key] = {
        type: "f",
        ...common,
        bytes: bytes.length,
        sha256: createHash("sha256").update(bytes).digest("hex"),
      }
      return
    }
    out[key] = { type: "other", ...common }
  }
  visit("")
  return out
}

function snapshotTrees() {
  const trees = {}
  for (const [name, root] of Object.entries(config.stateTrees ?? {})) {
    trees[name] = snapshotTree(root, config.stateTreeSkip?.[name] ?? [])
  }
  return trees
}

// Patch the child_process and filesystem seams before the packed bundle loads, so every attempted program spawn is
// recorded before it runs, including its exact argv and any stdin payload, and an optional synthetic crash can kill
// this process immediately after a matching applied effect but before the plugin contract can record confirmation.
const require = createRequire(import.meta.url)
const childProcess = require("node:child_process")
const originalSpawn = childProcess.spawn
childProcess.spawn = function patchedSpawn(command, args, options, ...rest) {
  const program = basename(String(command))
  const argv = Array.isArray(args) ? args.map(String) : []
  record({
    kind: "spawn",
    command: String(command),
    program,
    args: argv,
    cwd: typeof options === "object" && options !== null && typeof options.cwd === "string" ? options.cwd : null,
    env: typeof options === "object" && options !== null && options.env !== undefined ? clone(options.env) : null,
  })
  const child = originalSpawn.call(this, command, args, options, ...rest)
  if (child?.stdin?.end !== undefined) {
    const originalEnd = child.stdin.end.bind(child.stdin)
    child.stdin.end = function patchedEnd(chunk, ...endRest) {
      if (chunk !== undefined && chunk !== null) {
        record({ kind: "stdin", program, data: String(chunk) })
      }
      return originalEnd(chunk, ...endRest)
    }
  }
  if (crash?.on === "programClose" && crash.program === program && (crash.args ?? []).every((arg) => argv.includes(arg))) {
    child.once("close", () => process.kill(process.pid, "SIGKILL"))
  }
  return child
}
const fsPromises = require("node:fs/promises")
const crashMatches = (candidate) => {
  const path = String(candidate)
  if (typeof crash?.under === "string") return path.startsWith(crash.under)
  return typeof crash?.path === "string" && path === crash.path
}
if (crash?.on === "writeFile") {
  const originalOpen = fsPromises.open
  fsPromises.open = async function patchedOpen(path, flags, mode) {
    const handle = await originalOpen.call(this, path, flags, mode)
    if (!crashMatches(path)) return handle
    return new Proxy(handle, {
      get(target, property) {
        if (property === "writeFile") {
          return async (...args) => {
            const result = await target.writeFile(...args)
            process.kill(process.pid, "SIGKILL")
            return result
          }
        }
        const value = Reflect.get(target, property)
        return typeof value === "function" ? value.bind(target) : value
      },
    })
  }
} else if (crash?.on === "rename") {
  const originalRename = fsPromises.rename
  fsPromises.rename = async function patchedRename(from, to) {
    const result = await originalRename.call(this, from, to)
    if (crashMatches(to)) process.kill(process.pid, "SIGKILL")
    return result
  }
} else if (crash?.on === "rm") {
  const originalRm = fsPromises.rm
  fsPromises.rm = async function patchedRm(path, options) {
    const result = await originalRm.call(this, path, options)
    if (crashMatches(path)) process.kill(process.pid, "SIGKILL")
    return result
  }
} else if (crash?.on === "rmdir") {
  const originalRmdir = fsPromises.rmdir
  fsPromises.rmdir = async function patchedRmdir(path, options) {
    const result = await originalRmdir.call(this, path, options)
    if (crashMatches(path)) process.kill(process.pid, "SIGKILL")
    return result
  }
}
syncBuiltinESMExports()

const releasePrefix = "https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/"
const networkAttempts = []
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input)
  const method = init?.method ?? (input instanceof Request ? input.method : "GET")
  const headerSource = init?.headers ?? (input instanceof Request ? input.headers : undefined)
  const headers = headerSource === undefined ? {} : Object.fromEntries(new Headers(headerSource).entries())
  const body = typeof init?.body === "string" ? init.body : init?.body === undefined || init?.body === null ? null : String(init.body)
  let json = null
  if (typeof body === "string" && body.trim() !== "") {
    try { json = JSON.parse(body) } catch { json = null }
  }
  const request = {
    method,
    url,
    headers,
    body,
    json,
    redirect: typeof init?.redirect === "string" ? init.redirect : null,
    signal: init?.signal !== undefined ? "present" : null,
  }
  networkAttempts.push({ method, url })
  record({ kind: "fetch", ...request })
  if (url.startsWith(releasePrefix)) {
    const path = releaseFiles[url]
    if (typeof path === "string" && existsSync(path)) {
      return new Response(readFileSync(path), { status: 200 })
    }
  }
  return new Response(JSON.stringify({ error: "offline synthetic host" }), {
    status: 404,
    headers: { "content-type": "application/json" },
  })
}

const { evaluate } = await import("@we-the-rebel-alliance/plugin-contract/access")
const { createHostExecution, openExecutionJournal } = await import("@we-the-rebel-alliance/plugin-contract/execution")
const { createHostRegistration } = await import("@we-the-rebel-alliance/plugin-contract/register")

function codeOf(error) {
  if (error !== null && typeof error === "object") {
    if (typeof error.code === "string") return error.code
    if (error.data !== undefined && typeof error.data?.code === "string") return error.data.code
    if (error.message !== undefined) {
      const match = /^([A-Z][A-Z0-9_]+):/.exec(String(error.message))
      if (match !== null) return match[1]
    }
  }
  if (error instanceof Error) {
    const match = /^([A-Z][A-Z0-9_]+):/.exec(error.message)
    if (match !== null) return match[1]
  }
  return "UNAVAILABLE"
}

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

const journal = openExecutionJournal({ path: journalPath })
journal.recover()
const expiresAt = (typeof fixedNow === "number" ? fixedNow : Date.now()) + 86_400_000
const principal = { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_utilities_236_person" } }
const execution = createHostExecution({
  journal,
  authorize(request) {
    const stable = request.planId !== undefined
      ? `plan:${request.planId}`
      : `call:${request.sessionID}:${request.method}:${request.messageID}`
    return {
      operationId: `op:utilities:${request.plugin}:${request.method}:${stable}`,
      package: request.package,
      principal,
      credential: `credential:${request.account}`,
      policyVersion: "policy:utilities-test:1",
      authority: { policy: "test" },
      authorityExpiresAt: expiresAt,
      targets: {
        package: request.package,
        plugin: request.plugin,
        account: request.account,
        resource: request.action ?? "plugin",
      },
    }
  },
})
const hostRegistration = createHostRegistration({
  execution,
  authenticateInvocation(request) {
    return {
      sessionID: request.claimedSessionID,
      agent: "build",
      consumer: request.claimedConsumer ?? "build",
      messageID: "msg_utilities_236_rpc",
    }
  },
})

const agent = {
  id: "build",
  permissions: [{ action: "*", resource: "*", effect: "allow" }],
}
const tools = new Map()
const rpcHandlers = new Map()
const rpcRegistrations = []
const namespaces = []
const skills = []
const evaluateHooks = new Set()
let currentStep = null

function permissionDecision(action, resources) {
  const rules = [...agent.permissions, ...(currentStep?.rules ?? [])]
  let verdict = "allow"
  for (const resource of resources) {
    const one = evaluate(rules, action, resource)
    if (one === "deny") return "deny"
    if (one === "ask") verdict = "ask"
  }
  return verdict
}

const location = {
  project: { id: config.location.projectId, directory: config.location.projectDirectory },
  directory: config.location.directory,
}
const sourceOwner = `${config.sessions?.owner?.project ?? location.project.id}:${config.sessions?.owner?.directory ?? location.directory}`

function readCorpus() {
  if (typeof sessionConfig?.corpusPath !== "string" || !existsSync(sessionConfig.corpusPath)) {
    return { owner: { project: location.project.id, directory: location.directory }, rows: [] }
  }
  return JSON.parse(readFileSync(sessionConfig.corpusPath, "utf8"))
}

function encodeCursor(offset) {
  return Buffer.from(JSON.stringify({ v: 1, owner: sourceOwner, offset }), "utf8").toString("base64url")
}

function decodeCursor(token) {
  let value
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString("utf8"))
  } catch {
    throw new Error("CURSOR_INVALID: cursor is not a synthetic session page token")
  }
  if (value === null || typeof value !== "object" || value.v !== 1 || typeof value.owner !== "string" || !Number.isInteger(value.offset) || value.offset < 0) {
    throw new Error("CURSOR_INVALID: cursor is not a synthetic session page token")
  }
  if (value.owner !== sourceOwner) throw new Error(`CURSOR_OWNER_MISMATCH: cursor belongs to ${value.owner}, not ${sourceOwner}`)
  return value.offset
}

const savedResumeToken = typeof sessionConfig?.resumeCursorFile === "string" && existsSync(sessionConfig.resumeCursorFile) ? readFileSync(sessionConfig.resumeCursorFile, "utf8").trim() || null : null
let startedWithResume = false
function sessionList(input) {
  const useResume = input.cursor === undefined && !startedWithResume && savedResumeToken !== null
  const effectiveCursor = typeof input.cursor === "string" && input.cursor !== "" ? input.cursor : useResume ? savedResumeToken : null
  if (input.cursor === undefined) startedWithResume = true
  record({
    kind: "sourceList",
    step: currentStep?.id ?? null,
    input: clone(input),
    resumedCursor: useResume ? savedResumeToken : null,
    effectiveCursor,
  })
  const corpus = readCorpus()
  const owner = corpus.owner ?? { project: location.project.id, directory: location.directory }
  if (input.directory !== undefined && input.directory !== owner.directory) {
    throw new Error("SOURCE_DIRECTORY_MISMATCH: synthetic source has no such owner directory")
  }
  if (input.project !== undefined && input.project !== owner.project) {
    throw new Error("SOURCE_PROJECT_MISMATCH: synthetic source has no such owner project")
  }
  const rows = Array.isArray(corpus.rows) ? corpus.rows : []
  const offset = effectiveCursor === null ? 0 : decodeCursor(effectiveCursor)
  if (offset > rows.length) throw new Error("CURSOR_INVALID: cursor offset is past the synthetic session rows")
  const pageSize = typeof sessionConfig?.pageSize === "number" ? sessionConfig.pageSize : 1
  const data = rows.slice(offset, offset + pageSize)
  const nextOffset = offset + data.length
  let next
  if (data.length > 0 && nextOffset <= rows.length) {
    next = encodeCursor(nextOffset)
    if (typeof sessionConfig?.nextCursorFile === "string") writeFileSync(sessionConfig.nextCursorFile, `${next}\n`)
    if (nextOffset === rows.length && typeof sessionConfig?.finalCursorFile === "string") writeFileSync(sessionConfig.finalCursorFile, `${next}\n`)
  }
  return { data, cursor: { next } }
}

function sessionGet(input) {
  const corpus = readCorpus()
  const rows = Array.isArray(corpus.rows) ? corpus.rows : []
  const found = rows.find((row) => row.id === input.sessionID)
  if (found !== undefined) return found
  return {
    id: input.sessionID,
    projectID: location.project.id,
    agent: "build",
    permissions: [],
    time: { created: typeof fixedNow === "number" ? fixedNow : Date.now(), updated: typeof fixedNow === "number" ? fixedNow : Date.now() },
    location: { directory: location.directory },
  }
}

const context = {
  app: { version: "2.6.7" },
  options: config.options,
  location,
  agent: {
    transform: async (callback) => {
      callback({
        list: () => [agent],
        update: (id, change) => {
          if (id === agent.id) change(agent)
        },
      })
      return { dispose: async () => undefined }
    },
    list: async () => ({ data: [{ id: agent.id, permissions: [...agent.permissions] }] }),
    get: async () => ({ data: { permissions: [...agent.permissions] } }),
  },
  tool: {
    transform: async (callback) => {
      callback({
        namespace: (definition) => namespaces.push(definition),
        list: () => [...tools.values()].map((tool) => ({ id: tool.name, ...tool })),
        update: (id, change) => {
          const tool = tools.get(id)
          if (tool !== undefined) change(tool)
        },
        add: (tool) => {
          tools.set(tool.name, tool)
        },
      })
      return { dispose: async () => undefined }
    },
    list: async () => [...tools.values()],
  },
  skill: {
    transform: async (callback) => {
      callback({ add: (skill) => skills.push(skill) })
      return { dispose: async () => undefined }
    },
  },
  command: {
    transform: async (callback) => {
      callback({ add: () => undefined })
      return { dispose: async () => undefined }
    },
  },
  session: {
    list: async (input) => sessionList(input ?? {}),
    get: async (input) => sessionGet(input),
    synthetic: async () => undefined,
  },
  integration: {
    transform: async (callback) => {
      const editor = {
        update: () => undefined,
        method: { update: () => undefined },
      }
      callback(editor)
      return { dispose: async () => undefined }
    },
    connection: {
      active: async () => undefined,
      resolve: async () => undefined,
      status: async () => undefined,
    },
  },
  permission: {
    assert: async (request) => {
      const resources = [...(request.resources ?? [])]
      const action = request.action
      let verdict = permissionDecision(action, resources)
      if (verdict !== "deny") {
        const event = {
          sessionID: request.sessionID,
          action,
          resources,
          effect: verdict,
          ...(request.source === undefined ? {} : { source: request.source }),
          ...(request.metadata === undefined ? {} : { metadata: request.metadata }),
        }
        for (const callback of evaluateHooks) await callback(event)
        if (event.effect === "deny") verdict = "deny"
        else if (event.effect === "ask") verdict = "ask"
      }
      const base = {
        kind: "permission",
        step: currentStep?.id ?? null,
        action,
        resources,
        sessionID: request.sessionID ?? null,
        agent: request.agent ?? null,
        save: request.save ?? null,
        source: request.source ?? null,
        metadata: request.metadata ?? null,
        verdict,
      }
      if (verdict === "deny") {
        record({ ...base, decision: "deny" })
        throw Object.assign(new Error(`Permission denied: ${action}`), { _tag: "Permission.DeclinedError" })
      }
      if (verdict === "ask") {
        const answer = currentStep?.ask ?? "deny"
        record({ ...base, decision: answer })
        if (answer !== "approve") {
          throw Object.assign(new Error(`Permission declined: ${action}`), { _tag: "Permission.DeclinedError" })
        }
        return
      }
      record({ ...base, decision: "allow" })
    },
    hook: async (name, callback) => {
      if (name === "evaluate") evaluateHooks.add(callback)
      return { dispose: async () => { evaluateHooks.delete(callback) } }
    },
    list: async () => [],
    reply: async () => undefined,
  },
  rpc: {
    register: async (definition, handlers) => {
      rpcRegistrations.push(definition)
      for (const [name, handler] of Object.entries(handlers)) rpcHandlers.set(name, handler)
      return {
        events: { emit: async () => undefined },
        dispose: async () => undefined,
      }
    },
  },
}

function rpcCall() {
  return {
    signal: new AbortController().signal,
    error(_type, message, data) {
      return Object.assign(new Error(message), { code: data.code, next: data.next })
    },
  }
}

function toolCall(step, id) {
  return {
    sessionID: step.sessionID,
    agent: "build",
    messageID: step.messageID ?? `msg_${id}`,
    id: step.callID ?? `call_${id}`,
    signal: new AbortController().signal,
    codemode: step.codemode === true,
    progress: async () => undefined,
  }
}

function planIdOf(value) {
  if (value === null || typeof value !== "object") return undefined
  if (typeof value.planId === "string") return value.planId
  if (typeof value.output === "object" && value.output !== null && typeof value.output.planId === "string") {
    return value.output.planId
  }
  return undefined
}

const results = {}
let setupFailure = null
let dispose
try {
  const loaded = await import(pathToFileURL(entry).href)
  const definition = loaded.default ?? loaded.plugin
  if (definition === undefined || typeof definition.setup !== "function") {
    throw new Error("the packed entry exported no Plugin definition")
  }
  const proxied = new Proxy(context, {
    get(target, property) {
      if (property === "principal") return principal
      return Reflect.get(target, property)
    },
  })
  dispose = await definition.setup(proxied, hostRegistration.register)
  record({ kind: "tree", step: null, tree: snapshotTrees() })
  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]
    const id = step.id ?? `step_${index}`
    const sessionID = step.sessionID ?? "ses_fixture_1"
    let input
    if (step.planFrom !== undefined) {
      const source = results[step.planFrom]
      const planId = source?.ok === true ? planIdOf(source.value) : undefined
      if (planId === undefined) {
        results[id] = { ok: false, code: "UNAVAILABLE", message: `step ${step.planFrom} did not answer a planId` }
        record({ kind: "result", step: id, ok: false, code: "UNAVAILABLE" })
        continue
      }
      input = { planId, ...clone(step.inputExtra ?? {}) }
    } else {
      input = clone(step.input ?? {})
    }
    currentStep = { ...step, id, sessionID }
    const door = step.door === "rpc" ? "rpc" : step.codemode === true ? "codemode" : "tool"
    record({
      kind: "request",
      step: id,
      door,
      method: step.method,
      sessionID,
      input: clone(input),
      planFrom: step.planFrom ?? null,
      codemode: step.door === "rpc" ? null : step.codemode === true,
      ask: step.ask ?? null,
      rules: step.rules ?? null,
    })
    let result
    try {
      if (step.door === "rpc") {
        const handler = rpcHandlers.get(step.method)
        if (handler === undefined) throw new Error(`no registered RPC method ${step.method}`)
        const raw = await handler({ sessionID, input }, rpcCall())
        if (raw instanceof Error) throw raw
        result = { ok: true, value: clone(raw) }
      } else {
        const tool = tools.get(step.method)
        if (tool === undefined) throw new Error(`no registered tool ${step.method}`)
        const answer = await tool.execute(clone(input), toolCall({ ...step, sessionID }, id))
        result = { ok: true, value: clone(answer?.output) }
      }
    } catch (error) {
      result = { ok: false, code: codeOf(error), message: messageOf(error).slice(0, 1000) }
    }
    results[id] = result
    record({ kind: "result", step: id, ok: result.ok, code: result.ok ? null : result.code })
    record({ kind: "tree", step: id, tree: snapshotTrees() })
  }
} catch (error) {
  setupFailure = String(error?.stack ?? error).slice(0, 4000)
} finally {
  try {
    if (typeof dispose === "function") await dispose()
  } catch {}
  try {
    journal.close()
  } catch {}
}
const output = {
  ok: setupFailure === null,
  failure: setupFailure,
  results,
  tools: [...tools.keys()].sort(),
  rpcMethods: [...rpcHandlers.keys()].sort(),
  rpcRegistrations: rpcRegistrations.map((entry) => ({ id: entry.id, methods: Object.keys(entry.methods ?? {}), events: Object.keys(entry.events ?? {}) })),
  namespaces,
  skills: skills.map((skill) => skill.name),
  networkAttempts,
  agentPermissions: [...agent.permissions],
}
writeFileSync(outputPath, `${JSON.stringify(output, null, 2)}\n`)
if (setupFailure !== null) process.exitCode = 1
