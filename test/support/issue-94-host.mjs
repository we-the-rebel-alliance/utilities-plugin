// One phase in a real embedded OpenCode 2.6.7 host, using the supported @opencode/sdk and its real permission doors.
// The plugin is the packed ./server entry; provider traffic is routed only to the synthetic loopback release server.
// Usage: node test/support/issue-94-host.mjs <config.json>
import { readFileSync, writeSync } from "node:fs"
import { createRequire, syncBuiltinESMExports } from "node:module"
import { pathToFileURL } from "node:url"

const configPath = process.argv[2]
if (!configPath) throw new Error("usage: node test/support/issue-94-host.mjs <config.json>")
const config = JSON.parse(readFileSync(configPath, "utf8"))
const { entry, directory, options, steps, database, crash } = config
const realFetch = globalThis.fetch
const releasePrefix = "https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/"
const local = process.env.SYNTHETIC_RELEASE_URL
if (!local) throw new Error("SYNTHETIC_RELEASE_URL is missing")
globalThis.fetch = Object.assign((input, init) => {
  const url = input instanceof Request ? input.url : input instanceof URL ? input.href : String(input)
  if (url.startsWith(releasePrefix)) return realFetch(`${local}/${url.slice(releasePrefix.length)}`, init)
  if (url.startsWith(local) || url.startsWith("http://127.0.0.1:")) return realFetch(url, init)
  // Offline stand-in for any embedded-SDK probe of a model or version endpoint: answer, never contact the network.
  return Promise.resolve(new Response(JSON.stringify({ error: "offline synthetic host" }), { status: 404, headers: { "content-type": "application/json" } }))
}, realFetch)

// Optional synthetic-effect interruption seam: the fixture kills this process immediately after a matching filesystem
// effect completes, before the plugin contract can record confirmation. The shipped installer and adapter are unchanged.
if (crash !== undefined) {
  const require = createRequire(import.meta.url)
  const fsp = require("node:fs/promises")
  const matches = candidate => crash.under !== undefined
    ? String(candidate).startsWith(crash.under)
    : String(candidate) === crash.path
  if (crash.on === "rename") {
    const originalRename = fsp.rename
    fsp.rename = async (from, to) => {
      const result = await originalRename(from, to)
      if (matches(to)) process.kill(process.pid, "SIGKILL")
      return result
    }
  } else if (crash.on === "writeFile") {
    const originalOpen = fsp.open
    fsp.open = async (path, flags, mode) => {
      const handle = await originalOpen(path, flags, mode)
      if (!matches(path)) return handle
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
  } else {
    throw new Error(`unknown synthetic crash hook: ${JSON.stringify(crash)}`)
  }
  syncBuiltinESMExports()
}

const { OpenCode } = await import("@opencode/sdk")
const { createHostRegistration } = await import("@we-the-rebel-alliance/plugin-contract/register")
const definition = (await import(pathToFileURL(entry).href)).default
const hostRegistration = createHostRegistration({
  authenticateInvocation(request) {
    return { sessionID: request.claimedSessionID, agent: "build", consumer: "build", messageID: "msg_issue_94_rpc" }
  },
})
const principal = { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_issue_94_host" } }
const plugin = {
  id: definition.id,
  setup(context) {
    const proxy = new Proxy(context, {
      get(target, property) {
        if (property === "options") return options
        if (property === "principal") return principal
        return Reflect.get(target, property)
      },
    })
    return definition.setup(proxy, hostRegistration.register)
  },
}

const results = {}
const prompts = []
let failure
let host
try {
  host = await OpenCode.create({
    app: { name: "opencode", version: "2.6.7" },
    plugins: [plugin],
    database: { path: database },
    models: { fetch: false },
    fs: { filewatcher: false },
    config: { directory },
    log: { level: "error", emit: () => undefined },
  })
  const session = await host.sessions.create({ location: { directory }, agent: "build" })
  await host.sessions.prompt({ sessionID: session.id, text: "activate the utilities plugin", delivery: "queue", resume: false })
  const until = Date.now() + 30_000
  for (;;) {
    const active = await host.plugin.list({ location: { directory } }).then(list => list.data.some(item => item.id === "utilities"), () => false)
    if (active || Date.now() > until) break
    await new Promise(resolve => setTimeout(resolve, 25))
  }
  if (Date.now() > until) throw new Error("the utilities plugin did not activate")

  const withAsk = async (decision, work) => {
    let done = false
    const seen = new Set()
    const loop = (async () => {
      while (!done) {
        let listed
        try { listed = await host.permission.list({ sessionID: session.id }) } catch { break }
        const rows = Array.isArray(listed) ? listed : Array.isArray(listed?.data) ? listed.data : []
        for (const request of rows) {
          if (typeof request !== "object" || request === null || typeof request.id !== "string" || seen.has(request.id)) continue
          seen.add(request.id)
          const action = typeof request.action === "string" ? request.action : ""
          prompts.push({ action, decision })
          try {
            await host.permission.reply({
              sessionID: session.id,
              requestID: request.id,
              decision: decision === "approve" ? "once" : "reject",
              ...decision === "deny" ? { message: "The synthetic fixture declined this ask." } : {},
            })
          } catch {
            // The host may settle the request before the reply lands.
          }
        }
        if (!done) await new Promise(resolve => setTimeout(resolve, 2))
      }
    })()
    try {
      return await work()
    } finally {
      done = true
      await loop.catch(() => undefined)
    }
  }

  for (const step of steps) {
    let input = structuredClone(step.input ?? {})
    if (step.planFrom !== undefined) {
      const planned = results[step.planFrom]
      if (planned?.ok !== true || typeof planned.value?.planId !== "string") throw new Error(`step ${step.planFrom} did not answer a planId`)
      input = { planId: planned.value.planId }
    }
    const call = () => host.rpc.call({ rpcID: "utilities", method: step.method, input: { sessionID: session.id, input }, location: { directory } })
    try {
      const raw = await (step.ask === undefined ? call() : withAsk(step.ask, call))
      const value = raw !== null && typeof raw === "object" && "output" in raw ? raw.output : raw
      results[step.key ?? step.method] = { ok: true, value }
    } catch (cause) {
      results[step.key ?? step.method] = {
        ok: false,
        code: cause?.data?.code ?? cause?.type ?? "UNAVAILABLE",
        message: String(cause?.message ?? cause).slice(0, 500),
      }
    }
  }
} catch (cause) {
  failure = String(cause?.stack ?? cause).slice(0, 2000)
} finally {
  // A host teardown that stalls on a background resource must not hide the answers already collected; the parent
  // disposes the process, so give cleanup a short bounded window.
  await Promise.race([
    host?.close().catch(() => undefined),
    new Promise(resolve => setTimeout(resolve, 5000)),
  ])
}
writeSync(1, JSON.stringify({ results, prompts, failure }))
process.exit(0)
