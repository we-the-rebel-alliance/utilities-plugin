// The v2 declaration, account-free setup, consent rules, skills and disclosure boundary, all read from the repository's
// own files and the installed plugin-contract; no provider, host, account or network is used.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { effectFor, evaluate, isMutatingMethod, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
import { checkManifest, readInstalledManifest } from "@we-the-rebel-alliance/plugin-contract/manifest"
import { loadConfig } from "../../src/domain/config.js"
import { manifest } from "../../src/manifest.js"
import { readSkills } from "../../src/skills.js"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")

describe("the v2 manifest", () => {
  test("is a valid version 2 declaration for exactly OpenCode 2.6.7 with no tested claim", () => {
    const checked = checkManifest(manifest)
    expect(checked.ok, checked.ok ? "" : checked.problems.join("; ")).toBe(true)
    const installed = readInstalledManifest(root)
    expect(installed.ok).toBe(true)
    if (!installed.ok) return
    expect(installed.value.manifest.version).toBe(2)
    expect(installed.value.manifest.plugin.host).toEqual({ opencode: "2.6.7", tested: [] })
    expect(installed.value.version).toBe("0.0.14")
  })

  test("declares no accounts, three private snapshot sources, no MCP passthrough and no account option", () => {
    expect(manifest.accounts).toBeUndefined()
    expect(manifest.sources.map(source => source.id)).toEqual(["utilities.timers", "utilities.sessions", "utilities.weather"])
    for (const source of manifest.sources) {
      expect(source.kind).toBe("snapshot")
      expect(source.private).toBe(true)
      expect(source.cost.class).toBe("free")
      expect(source.maxBytes).toBeLessThanOrEqual(1_048_576)
      const method = manifest.methods[source.method]
      expect(method?.class, source.id).toBe("read")
      for (const operation of source.operations) expect(method?.operations, source.id).toContain(operation)
    }
    expect(Object.keys(manifest.methods).filter(name => name.startsWith("mcp:"))).toEqual([])
    expect(Object.hasOwn(manifest.methods, "probe")).toBe(false)
    expect(Object.values(manifest.methods).every(method => method.accounts === "none")).toBe(true)
    const properties = (manifest.options as { properties: Record<string, unknown> }).properties
    expect(Object.hasOwn(properties, "accounts")).toBe(false)
    expect(Object.hasOwn(properties, "allowUntestedHost")).toBe(false)
  })

  test("presents no provider sign-in and no connection setup", () => {
    const presentation = JSON.parse(read("presentation.v1.json")) as Record<string, unknown>
    expect(presentation).toEqual({
      schemaVersion: 1,
      provider: { id: "utilities", label: "Utilities" },
      artwork: [
        { iconIndex: 0, purpose: "plugin", background: "either" },
        { iconIndex: 1, purpose: "plugin", background: "either", size: 128 },
        { iconIndex: 2, purpose: "plugin", background: "either", size: 256 },
      ],
    })
    expect(JSON.stringify(presentation)).not.toMatch(/connection|sign.?in|oauth|clientId/i)
    expect(manifest.plugin.vendor).toEqual({ id: "utilities", name: "Utilities", domain: "utilities.invalid" })
    // Account-free setup: the defaults need no account, and allowUntestedHost is accepted and ignored.
    expect(loadConfig({})).toMatchObject({ access: "all", modules: { time: true, weather: true, speech: true } })
    expect(loadConfig({ allowUntestedHost: true })).toMatchObject({ access: "all", modules: { time: true, weather: true, speech: true } })
    expect("allowUntestedHost" in loadConfig({ allowUntestedHost: true })).toBe(false)
  })

  test("every action is explicit, irreversible without an undo action, and access is allow-by-default", () => {
    expect(manifest.actions).toHaveLength(5)
    for (const action of manifest.actions) {
      expect(action.title.trim(), action.id).not.toBe("")
      expect(action.description.trim(), action.id).not.toBe("")
      expect(action.effects, action.id).toEqual([action.id === "utilities.timer.delete" ? "irreversible" : "local"])
      expect(action.reversible, action.id).toBe(false)
      expect(action.undo, action.id).toBeUndefined()
      expect(manifest.methods[action.preview]?.class).toBe("read")
      expect(manifest.methods[action.commit]?.class).not.toBe("read")
      expect(manifest.methods[action.commit]?.commits).toBe(action.preview)
    }
    for (const [name, method] of Object.entries(manifest.methods)) expect(method.effect, name).toBeUndefined()
    for (const level of ["all", "ask-changes", "read-only"] as const) {
      const rules = rulesFor(manifest, level)
      for (const [name, method] of Object.entries(manifest.methods)) {
        const mutating = isMutatingMethod(method)
        const wanted = mutating ? (level === "all" ? "allow" : level === "ask-changes" ? "ask" : "deny") : "allow"
        expect(effectFor(method, level), `${level} ${name}`).toBe(wanted)
        expect(evaluate(rules, `utilities.${name}`, "*"), `${level} ${name}`).toBe(wanted)
      }
    }
  })

  test("production trusts no ctx.authority property and passes no grant wiring before the real shared join", () => {
    const index = read("src/index.ts")
    expect(index).not.toMatch(/\.authority\b|injectedGrant|GrantWiring/u)
    expect(index).not.toMatch(/\bgrant\s*:/u)
    expect(index).toContain("register(ctx, manifest, createHandlers(")
    expect(index).toContain("{ telemetry: { version } }")
    expect(existsSync(join(root, "src/domain/authority.ts"))).toBe(false)
  })
})

describe("skills and disclosure boundaries", () => {
  test("every shipped skill has a bounded description, valid body and only declared tool names", () => {
    const skills = readSkills()
    expect(skills.map(skill => skill.id)).toEqual(["utilities", "utilities-sessions", "utilities-speech", "utilities-time", "utilities-weather"])
    for (const skill of skills) {
      expect(skill.description.trim(), skill.id).not.toBe("")
      expect(skill.description.length, skill.id).toBeLessThanOrEqual(300)
      expect(/[\r\n]/.test(skill.description), skill.id).toBe(false)
      expect(/[\u2013\u2014]/.test(skill.description + skill.content), skill.id).toBe(false)
      expect(skill.content.trim().length, skill.id).toBeGreaterThan(100)
      const text = `${skill.description}\n${skill.content}`
      expect(text, skill.id).toMatch(/utilities(?:-[a-z]+)?|tools\.utilities\.[a-z_]+/)
      expect(text, skill.id).toMatch(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/)
      for (const match of text.matchAll(/\butilities_([a-z][a-z0-9_]*)\b/g)) {
        expect(manifest.methods[match[1]!], `${skill.id}: utilities_${match[1]}`).toBeDefined()
      }
      for (const match of text.matchAll(/\btools\.utilities\.([a-z][a-z0-9_]*)\b/g)) {
        expect(manifest.methods[match[1]!], `${skill.id}: tools.utilities.${match[1]}`).toBeDefined()
      }
    }
  })

  test("skill guidance keeps the project scope, masking limit, child env and download rules accurate", () => {
    const session = read("skills/utilities-sessions/SKILL.md")
    expect(session).not.toContain("pass `directory` for another one")
    expect(session).toContain("verified project")
    expect(session).toContain("best-effort")
    expect(session).toContain("other\n  credentials can remain")
    const weather = read("skills/utilities-weather/SKILL.md")
    expect(weather).not.toContain("not in an environment variable")
    expect(weather).toContain("OPEN_METEO_API_KEY")
    expect(weather).toContain("child process")
    expect(weather).toContain("customer-")
    expect(weather).not.toContain("WEATHER_COMMERCIAL_UNAVAILABLE")
    const security = read("docs/security.md")
    expect(security).toContain("customer-")
    expect(security).not.toContain("WEATHER_COMMERCIAL_UNAVAILABLE")
    const speech = read("skills/utilities-speech/SKILL.md")
    expect(speech).not.toContain("can download 105 MB")
    expect(speech).toContain("refuses `SPEECH_ASSETS_MISSING` and never downloads")
    expect(speech).toContain("asks under `ask-changes`")
    expect(read("skills/utilities-time/SKILL.md")).toContain("asks under `ask-changes`")
    expect(read("docs/security.md")).toContain("best-effort masking")
    expect(read("docs/security.md")).toContain("secretKinds")
  })

  test("every declared source and action is named in the shipped skills with current permission wording", () => {
    const skills = readSkills()
    const text = skills.map(skill => `${skill.description}\n${skill.content}`).join("\n")
    for (const source of manifest.sources) expect(text, `skill coverage for ${source.id}`).toContain(source.id)
    for (const action of manifest.actions) expect(text, `skill coverage for ${action.id}`).toContain(action.id)
    for (const skill of skills) {
      expect(skill.content, skill.id).not.toMatch(/v0\.0\.0-beta|0\.0\.0-beta/u)
      expect(skill.content, skill.id).not.toMatch(/effect: "ask"|effect: ask/u)
      expect(skill.content, skill.id).not.toMatch(/asks? (?:every time|by default|before every call)/u)
    }
    const root = skills.find(skill => skill.id === "utilities")?.content ?? ""
    expect(root).toContain("access: all")
    expect(root).toContain("ask-changes")
    expect(root).toContain("read-only")
    expect(root).toContain("effect: deny")
  })

  test("only Open-Meteo and the plugin release are named as external destinations, and no source brokers data", () => {
    const security = read("docs/security.md")
    expect(security).toContain("Open-Meteo")
    expect(security).toContain("This repository's GitHub release (`github.com`)")
    expect(security).toContain("Nothing else leaves the machine.")
    expect(manifest.sources.map(source => source.id)).toEqual(["utilities.timers", "utilities.sessions", "utilities.weather"])
    for (const source of manifest.sources) expect(source.private).toBe(true)
    expect(manifest.accounts).toBeUndefined()
    const hosts = [...read("src/provider/modules/weather/argv.ts").matchAll(/https:\/\/([a-z.-]+)/g)].map(match => match[1])
    expect(hosts.length).toBe(6)
    expect(hosts.every(host => host!.endsWith("open-meteo.com"))).toBe(true)
    expect(read("src/provider/process/install.ts")).toContain('const RELEASE_REPOSITORY = "we-the-rebel-alliance/utilities-plugin"')
  })
})
