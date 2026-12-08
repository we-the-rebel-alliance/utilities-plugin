// The time and weather programs are built from this repository alone. `native/sources.json` names each crate's manifest
// under `native/`, and `scripts/native-build.sh` builds that manifest with `--locked`: no clone, no fetch, and no copy of
// the crates under `native/locks/` for the build to compare a checkout against. The `native` job in ci.yml builds them
// strictly, so a checkout that stopped building from this tree fails there.
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string): string => readFileSync(join(root, path), "utf8")
const sources = () => JSON.parse(read("native/sources.json")) as { rust: string; binaries: Record<string, string> }
const BUILD = "scripts/native-build.sh"

describe("the native sources", () => {
  test("names each program's manifest in this repository, and no remote repository", () => {
    expect(sources().binaries).toEqual({
      "time-keep": "native/time-keep/Cargo.toml",
      "weather-signal": "native/weather-signal/Cargo.toml",
    })
    expect(read("native/sources.json")).not.toMatch(/github\.com|"repo"|"commit"/u)
  })

  test("every named manifest exists and locks its graph", () => {
    for (const [name, manifest] of Object.entries(sources().binaries)) {
      expect(existsSync(join(root, manifest)), `${manifest} is missing`).toBe(true)
      expect(read(manifest)).toMatch(new RegExp(`^name = "${name}"$`, "mu"))
      expect(existsSync(join(root, manifest, "..", "Cargo.lock")), `${manifest} has no Cargo.lock`).toBe(true)
    }
  })

  test("the build compiles each manifest with --locked and verifies its licence", () => {
    const build = read(BUILD)
    expect(build).toContain(`.binaries['$name']`)
    expect(build).toContain('cargo "+$RUST" "$CARGO" --locked --release')
    expect(build).toContain('licenses/upstream/$name-MIT.txt')
  })

  test("the build neither clones nor fetches a program's source", () => {
    const build = read(BUILD).split("\n").filter((line) => !line.trimStart().startsWith("#")).join("\n")
    expect(build).not.toMatch(/\bgit (?:init|remote|fetch|checkout|clone)\b/u)
    expect(build).not.toContain("NATIVE_BUILD_ROOT/src")
  })

  test("nothing keeps a second copy of the lockfiles", () => {
    expect(existsSync(join(root, "native/locks"))).toBe(false)
  })

  test("ci.yml's native job builds them strictly before the gate", () => {
    const workflow = parseYaml(read(".github/workflows/ci.yml")) as {
      jobs?: Readonly<Record<string, { steps?: readonly { name?: string; run?: string }[] }>>
    }
    const steps = workflow.jobs?.["native"]?.steps ?? []
    expect(steps.some((step) => (step.run ?? "").trim() === "npm run native:ensure")).toBe(true)
  })
})
