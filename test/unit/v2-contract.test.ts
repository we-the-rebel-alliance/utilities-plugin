// The v2 declaration, account-free setup, consent rules, skills and disclosure boundary, all read from the repository's
// own files and the installed plugin-contract; no provider, host, account or network is used.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { effectFor, evaluate, rulesFor } from "@we-the-rebel-alliance/plugin-contract/access"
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
    expect(installed.value.version).toBe("0.0.0-beta.3")
  })

  test("declares no accounts, no sources, no MCP passthrough and no account option", () => {
    expect(manifest.accounts).toBeUndefined()
    expect(manifest.sources).toEqual([])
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

  test("every action is explicit, irreversible without an undo action, and every read is allowed", () => {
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
    for (const name of ["timer_delete", "speech_synthesize", "native_install", "speech_install"]) {
      expect(manifest.methods[name]?.effect, name).toBe("ask")
    }
    expect(manifest.methods["timer_set"]?.effect).toBeUndefined()
    const expected: Record<"all" | "ask-changes" | "read-only", Record<string, "allow" | "ask" | "deny">> = {
      all: { read: "allow", write: "allow", delete: "ask", export: "ask", admin: "ask" },
      "ask-changes": { read: "allow", write: "ask", delete: "ask", export: "ask", admin: "ask" },
      "read-only": { read: "allow", write: "deny", delete: "deny", export: "deny", admin: "deny" },
    }
    for (const level of ["all", "ask-changes", "read-only"] as const) {
      const rules = rulesFor(manifest, level)
      for (const [name, method] of Object.entries(manifest.methods)) {
        const base = expected[level][method.class]!
        const wanted = method.effect === "deny" ? "deny" : method.effect === "ask" && base === "allow" ? "ask" : base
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
    expect(speech).toContain("asks for confirmation under every access level")
    expect(read("skills/utilities-time/SKILL.md")).toContain("asks for confirmation under every access level")
    expect(read("docs/security.md")).toContain("best-effort masking")
    expect(read("docs/security.md")).toContain("secretKinds")
  })

  test("only Open-Meteo and the plugin release are named as external destinations, and no source brokers data", () => {
    const security = read("docs/security.md")
    expect(security).toContain("Open-Meteo")
    expect(security).toContain("This repository's GitHub release (`github.com`)")
    expect(security).toContain("Nothing else leaves the machine.")
    expect(manifest.sources).toEqual([])
    expect(manifest.accounts).toBeUndefined()
    const hosts = [...read("src/provider/modules/weather/argv.ts").matchAll(/https:\/\/([a-z.-]+)/g)].map(match => match[1])
    expect(hosts.length).toBe(6)
    expect(hosts.every(host => host!.endsWith("open-meteo.com"))).toBe(true)
    expect(read("src/provider/process/install.ts")).toContain('const RELEASE_REPOSITORY = "we-the-rebel-alliance/utilities-plugin"')
  })
})
