// The weather-signal crate lives in this repository, under native/weather-signal, so the native build can stop cloning
// it from the owner's personal account (principles#137). The copy is the pinned source, not a fork: its Cargo.toml
// names this repository and publishes nothing, its Cargo.lock is the lock the build has always verified, and its
// LICENSE is the committed upstream text. `scripts/native-build.sh` compares a remote checkout against
// native/locks/<name>.Cargo.lock, so the two must agree until the follow-up builds from this folder instead.
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string): string => readFileSync(join(root, path), "utf8")
const CRATE = "native/weather-signal"

/** The crate's own files: the program, its tests, its lock and its licence. No README, docs, CI or toolchain file. */
const FILES = [
  "Cargo.lock",
  "Cargo.toml",
  "LICENSE",
  "src/app.rs",
  "src/cache.rs",
  "src/cli.rs",
  "src/main.rs",
  "src/mcp.rs",
  "src/models.rs",
  "src/output.rs",
  "src/signals.rs",
  "src/util.rs",
  "tests/mcp_protocol.rs",
] as const

/** Every file under the crate, relative to it, but for cargo's `target`, which a local build writes and `.gitignore`
 * keeps out of the tree. */
function crateFiles(prefix = ""): string[] {
  if (!existsSync(join(root, CRATE))) return []
  return readdirSync(join(root, CRATE, prefix), { withFileTypes: true }).flatMap((entry) => {
    const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) return entry.name === "target" ? [] : crateFiles(path)
    return [path]
  })
}

const cargo = () => read(`${CRATE}/Cargo.toml`)

describe("the weather-signal crate vendored under native/", () => {
  test("holds the pinned crate's files and nothing else", () => {
    expect(crateFiles().sort()).toEqual([...FILES].sort())
  })

  test("keeps the binary's name, which the build installs from cargo's release folder", () => {
    expect(cargo()).toMatch(/^name = "weather-signal"$/mu)
    expect(existsSync(join(root, CRATE, "src/main.rs"))).toBe(true)
  })

  test("publishes nothing and names this repository, as the speech bridge does", () => {
    expect(cargo()).toMatch(/^publish = false$/mu)
    expect(cargo()).toMatch(/^repository = "https:\/\/github\.com\/we-the-rebel-alliance\/utilities-plugin"$/mu)
    // The crate's own README, docs site and homepage stay behind with the archived repository.
    expect(cargo()).not.toMatch(/^readme = /mu)
    expect(cargo()).not.toMatch(/^homepage = /mu)
    expect(cargo()).not.toMatch(/^documentation = /mu)
  })

  test("names no personal account in the crate's metadata", () => {
    expect(cargo()).not.toContain("joe-broadhead")
  })

  test("carries the Cargo.lock the native build verifies, byte for byte", () => {
    expect(read(`${CRATE}/Cargo.lock`)).toBe(read("native/locks/weather-signal.Cargo.lock"))
  })

  test("carries the committed upstream licence, byte for byte", () => {
    expect(read(`${CRATE}/LICENSE`)).toBe(read("licenses/upstream/weather-signal-MIT.txt"))
  })

  test("is not ignored: cargo's target folder is the only build output it may write", () => {
    const lines = read(".gitignore").split("\n")
    expect(lines).toContain("native/*/target/")
    expect(lines.filter((line) => line.includes("weather-signal"))).toEqual([])
  })
})
