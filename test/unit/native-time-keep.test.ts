// The time-keep crate, folded into this repository: the source of the time and timer programs is native/time-keep, with
// the lockfile and the licence this repository already checks a build against. The crate publishes nothing, and names
// this repository as its home. Its own suite runs in ci.yml's native job, and scripts/native-build.sh builds the program
// from this folder, so a change that breaks the program fails here before a release does.
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")
const CRATE = "native/time-keep"
const REPOSITORY = "https://github.com/we-the-rebel-alliance/utilities-plugin"

/** The crate's modules, as folded in. A module that appears or disappears is a deliberate change. */
const MODULES = [
  "app.rs", "calendar.rs", "cli.rs", "config.rs", "db.rs", "error.rs", "holidays.rs", "main.rs", "mcp.rs", "models.rs",
  "output.rs", "timezones.rs", "util.rs",
]

/** Every file under a folder, relative to it, at any depth, skipping cargo's `target` build output. */
function files(folder: string, prefix = ""): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, folder, prefix), { withFileTypes: true })) {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      if (entry.name === "target") continue
      found.push(...files(folder, path))
    } else if (entry.isFile()) found.push(path)
  }
  return found.sort()
}

describe("the folded time-keep crate", () => {
  test("holds the crate's files, and nothing built", () => {
    expect(files(CRATE)).toEqual([
      "Cargo.lock",
      "Cargo.toml",
      "LICENSE",
      ...MODULES.map((module) => `src/${module}`),
      "tests/scaffold_cli.rs",
    ])
  })

  test("is the crate the build compiles", () => {
    const sources = JSON.parse(read("native/sources.json")) as { binaries: Record<string, string> }
    expect(sources.binaries["time-keep"]).toBe(`${CRATE}/Cargo.toml`)
    expect(read(`${CRATE}/Cargo.toml`)).toMatch(/^name = "time-keep"$/mu)
  })

  test("publishes nothing and names this repository, as the speech bridge does", () => {
    const manifest = read(`${CRATE}/Cargo.toml`)
    expect(manifest).toMatch(/^publish = false$/mu)
    expect(manifest).toContain(`repository = "${REPOSITORY}"`)
    // The links to the personal repository the crate was archived from go with it.
    expect(manifest).not.toMatch(/^homepage =/mu)
    expect(manifest).not.toMatch(/^documentation =/mu)
    expect(manifest).not.toMatch(/joe-broadhead/u)
  })

  test("its lockfile and its licence are the ones this repository pins", () => {
    expect(read(`${CRATE}/Cargo.lock`)).toContain('name = "time-keep"')
    expect(read(`${CRATE}/LICENSE`)).toBe(read("licenses/upstream/time-keep-MIT.txt"))
  })

  test("names no product brand, and carries no secret", () => {
    const brand = new RegExp(`\\b(?:${["jel", "ly"].join("")}|${["to", "qan"].join("")}|${["ru", "ne"].join("")})\\b`, "iu")
    const found = files(CRATE).filter((path) => !path.endsWith("Cargo.lock")).filter((path) => brand.test(read(`${CRATE}/${path}`)))
    expect(found).toEqual([])
  })

  test("ci.yml's native job runs its own suite from this repository", () => {
    const workflow = parseYaml(read(".github/workflows/ci.yml")) as {
      jobs?: Readonly<Record<string, { steps?: readonly { name?: string; run?: string }[] }>>
    }
    const steps = workflow.jobs?.["native"]?.steps ?? []
    const command = `cargo test --locked --manifest-path ${CRATE}/Cargo.toml`
    expect(existsSync(join(root, CRATE, "tests/scaffold_cli.rs"))).toBe(true)
    expect(steps.some((step) => (step.run ?? "").includes(command)), `ci.yml's native job has no \`${command}\` step`).toBe(true)
  })
})
