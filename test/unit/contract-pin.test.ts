// The one contract pin: the tag in package.json must be the installed contract release, the lockfile must resolve that
// tag to one commit over git+https, and every page that names the pin must agree. A stale copy is otherwise invisible
// until a release fails, and npm can quietly write git+ssh back into the lockfile on some machines.
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(`${root}/${path}`, "utf8")
const json = <T>(path: string) => JSON.parse(read(path)) as T
const PIN = /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#v(\d+\.\d+\.\d+)$/u
const RESOLVED = /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#([a-f0-9]{40})$/u

interface Lockfile {
  readonly packages: Record<string, { readonly version?: string; readonly resolved?: string; readonly devDependencies?: Record<string, string> }>
}

const pkg = json<{ readonly devDependencies: Record<string, string> }>("package.json")
const installed = json<{ readonly version: string }>("node_modules/@we-the-rebel-alliance/plugin-contract/package.json")
const lock = json<Lockfile>("package-lock.json")
const pin = pkg.devDependencies["@we-the-rebel-alliance/plugin-contract"] ?? ""
const tag = PIN.exec(pin)?.[1] ?? ""
const entry = lock.packages["node_modules/@we-the-rebel-alliance/plugin-contract"]
const commit = RESOLVED.exec(entry?.resolved ?? "")?.[1] ?? ""

describe("the plugin-contract pin", () => {
  test("package.json names the installed release over git+https", () => {
    expect(PIN.test(pin), pin).toBe(true)
    expect(tag).toBe(installed.version)
  })

  test("the lockfile resolves the same tag to its commit over git+https, with no git+ssh", () => {
    expect(lock.packages[""]?.devDependencies?.["@we-the-rebel-alliance/plugin-contract"]).toBe(pin)
    expect(entry?.version).toBe(tag)
    expect(RESOLVED.test(entry?.resolved ?? ""), entry?.resolved).toBe(true)
    expect(commit).toMatch(/^[a-f0-9]{40}$/u)
    expect(read("package-lock.json")).not.toContain("git+ssh://")
  })

  test("README and the contract page name the same tag and commit", () => {
    const readme = read("README.md")
    expect(readme).toContain(`plugin-contract at \`v${tag}\``)
    expect(readme).toContain(`by commit \`${commit}\``)
    const contract = read("docs/reference/contract.md")
    const row = contract.split("\n").find(line => line.startsWith("| [plugin-contract]"))
    expect(row, "docs/reference/contract.md has no plugin-contract row").toBeDefined()
    expect(row).toContain(`v${tag}`)
    expect(row).toContain(`\`#v${tag}\``)
    expect(row).toContain(`\`${commit}\``)
  })

  test("the testing page keeps the tag and links to the one contract page for the commit", () => {
    const testing = read("docs/development/testing.md")
    expect(testing).toContain(`plugin-contract.git#v${tag}`)
    expect(testing).toContain("../reference/contract.md")
    expect(testing).not.toContain(commit)
  })

  test("NOTICE carries the installed release's heading", () => {
    expect(read("NOTICE")).toContain(`## @we-the-rebel-alliance/plugin-contract ${installed.version} (MIT), in dist/index.js`)
  })
})
