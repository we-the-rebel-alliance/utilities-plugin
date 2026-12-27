// One real embedded OpenCode 2.6.7 host in a fresh process, so no skill registered by another host can leak in, and the
// event log this run appends is the only one read. The parent test sets an isolated HOME/XDG and passes the plugin entry
// and the location directory.
// Usage: node test/support/host-probe.mjs <entry> <directory>
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

const [entry, directory] = process.argv.slice(2)
if (!entry || !directory) throw new Error("usage: node test/support/host-probe.mjs <entry> <directory>")
// A value nothing else in the run carries, so a test can prove a call's input never reaches the log.
const timer = `timer-${randomUUID()}`

const { OpenCode } = await import("@opencode/sdk")
const { createHostRegistration } = await import("@we-the-rebel-alliance/plugin-contract/register")
const definition = (await import(pathToFileURL(entry).href)).default
const hostRegistration = createHostRegistration({
  authenticateInvocation(request) {
    return { sessionID: request.claimedSessionID, agent: "build", consumer: "build", messageID: "msg_probe_rpc" }
  },
})
const plugin = {
  id: definition.id,
  setup(context) {
    const principal = { actor: { kind: "agent", id: "build" }, onBehalfOf: { kind: "person", id: "acct_utilities_probe" } }
    const proxy = new Proxy(context, {
      get(target, property) {
        if (property === "principal") return principal
        return Reflect.get(target, property)
      },
    })
    return definition.setup(proxy, hostRegistration.register)
  },
}
const host = await OpenCode.create({
  app: { name: "opencode", version: "2.6.7" },
  plugins: [plugin],
  database: { path: join(process.env.TMPDIR ?? tmpdir(), `opencode-probe-${randomUUID()}.db`) },
  models: { fetch: false },
  fs: { filewatcher: false },
  config: { directory },
  log: { level: "error", emit: () => undefined },
})
try {
  const session = await host.sessions.create({ location: { directory }, agent: "build" })
  await host.sessions.prompt({ sessionID: session.id, text: "activate the utilities plugin", delivery: "queue" }).catch(() => undefined)
  const until = Date.now() + 20_000
  for (;;) {
    const active = await host.plugin.list({ location: { directory } }).then((list) => list.data.some(item => item.id === "utilities"), () => false)
    if (active || Date.now() > until) break
    await new Promise(resolve => setTimeout(resolve, 100))
  }
  const skills = await host.skill.list({ location: { directory } })
  const commands = await host.command.list({ location: { directory } })
  const integrations = await host.integration.list({ location: { directory } })
  const answer = await host.rpc.call({ rpcID: "utilities", method: "status", input: { sessionID: session.id, input: {} }, location: { directory } })
  // A non-read call over RPC with no plan: the door refuses it, and the refusal is one event in the log. A commit
  // takes only { planId }, and a planId no preview answered is refused.
  let refusal = "none"
  try {
    await host.rpc.call({ rpcID: "utilities", method: "timer_set", input: { sessionID: session.id, input: { planId: "no-plan" } }, location: { directory } })
    refusal = "ran"
  } catch (cause) {
    refusal = cause?.data?.code ?? cause?.type ?? "UNAVAILABLE"
  }
  process.stdout.write(JSON.stringify({
    skills: skills.data,
    commands: commands.data,
    integrations: integrations.data,
    status: answer.output,
    sessionID: session.id,
    timer,
    refusal,
    log: readEventLog(),
  }))
} finally {
  await host.close().catch(() => undefined)
}
process.exit(0)

/** The plugin's own log, at the default path the contract gives `register`, under this run's isolated data root. */
function readEventLog() {
  const data = process.env.XDG_DATA_HOME ?? join(process.env.HOME ?? tmpdir(), ".local", "share")
  try {
    return readFileSync(join(data, "opencode", "plugin-data", "utilities", "events.jsonl"), "utf8")
  } catch {
    return ""
  }
}
