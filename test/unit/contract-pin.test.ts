// The one contract pin: the tag in package.json must be the installed contract release, the lockfile must resolve that
// tag to one commit over git+https, and every page that names the pin must agree. A stale copy is otherwise invisible
// until a release fails, and npm can quietly write git+ssh back into the lockfile on some machines.
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(`${root}/${path}`, "utf8")
const json = <T>(path: string) => JSON.parse(read(path)) as T

/** Every Markdown page under a folder, at any depth. */
function markdownFiles(folder: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    const path = `${folder}/${entry.name}`
    if (entry.isDirectory()) found.push(...markdownFiles(path))
    else if (entry.name.endsWith(".md")) found.push(path)
  }
  return found
}

/** The brands this repository must never carry, in pieces so this test does not write them either. */
const BRANDS = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]
/** The first two brands at a word start; the third needs both edges, so `prune` stays out. */
const BRAND = new RegExp(`(?:^|[^a-z0-9])(?:${BRANDS[0]}|${BRANDS[1]})`, "iu")
const THIRD = new RegExp(`(?:^|[^a-z0-9])${BRANDS[2]}(?:s|[^a-z0-9]|$)`, "iu")
const brandIn = (text: string) => BRAND.exec(text) ?? THIRD.exec(text)
const PIN = /^git\+https:\/\/github\.com\/we-the-rebel-alliance\/plugin-contract\.git#v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/u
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

  test("the built entry carries no product brand, and the brand matcher catches one", () => {
    expect(brandIn(read("dist/index.js")), "dist/index.js carries a product brand").toBeNull()
    expect(brandIn("function prune() {}"), "an ordinary word containing the third brand").toBeNull()
    expect(brandIn(`var brand = "${BRANDS[0]}"`)).not.toBeNull()
    expect(brandIn(`var brand = "${BRANDS[1]}"`)).not.toBeNull()
    expect(brandIn(`var brand = "${BRANDS[2]}"`)).not.toBeNull()
  })

  test("README and every docs page carry no em or en dash", () => {
    const found = ["README.md", ...markdownFiles("docs")].filter(path => /[\u2013\u2014]/u.test(read(path)))
    expect(found).toEqual([])
  })
})
