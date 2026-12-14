// The release's SHA256SUMS covers every asset the Release carries. The reusable release workflow writes it once, in
// `build`, over the tarball, `conformance.json` and the native files the caller's `extra-artifact` names; nothing uploads
// after the Release exists. A host refuses a Release that carries a file its sums does not name (metal#452,
// utilities-plugin#67), so the rule is held here as well as in the workflow.
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "vitest"
import { NOT_SUMMED, releaseNames, sumsProblems } from "../../scripts/release-sums.mjs"

const cleanups: string[] = []
afterEach(() => {
  for (const directory of cleanups.splice(0)) rmSync(directory, { recursive: true, force: true })
})

const digest = (bytes: string) => createHash("sha256").update(bytes).digest("hex")

/** A staging folder with one file per name, each holding its own name so two files never share a digest. */
function staged(names: readonly string[]): string {
  const directory = mkdtempSync(join(tmpdir(), "utilities-release-sums-"))
  cleanups.push(directory)
  for (const name of names) writeFileSync(join(directory, name), `${name}\n`)
  return directory
}

/** `sha256sum` output over the folder's files, written the way the reusable release workflow writes it. */
function writeSums(directory: string, names: readonly string[]): void {
  const lines = names
    .map(name => `${digest(readFileSync(join(directory, name), "utf8"))}  ${name}`)
    .sort((a, b) => (a.slice(66) < b.slice(66) ? -1 : a.slice(66) > b.slice(66) ? 1 : 0))
  writeFileSync(join(directory, "SHA256SUMS"), `${lines.join("\n")}\n`)
}

/** The twelve files a Release with a native run carries. */
const TWELVE = [
  "we-the-rebel-alliance-utilities-plugin-0.0.10.tgz",
  "conformance.json",
  "native.json",
  "time-keep-darwin-arm64.gz",
  "time-keep-darwin-x64.gz",
  "time-keep-linux-arm64-gnu.gz",
  "time-keep-linux-x64-gnu.gz",
  "weather-signal-darwin-arm64.gz",
  "weather-signal-darwin-x64.gz",
  "weather-signal-linux-arm64-gnu.gz",
  "weather-signal-linux-x64-gnu.gz",
]

describe("the release's SHA256SUMS", () => {
  test("names every file in the folder but the sums and its signature, by bare name", () => {
    expect(NOT_SUMMED).toEqual(["SHA256SUMS", "SHA256SUMS.minisig"])
    const directory = staged([...TWELVE, "SHA256SUMS", "SHA256SUMS.minisig"])
    expect(releaseNames(directory)).toEqual([...TWELVE].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
    writeSums(directory, TWELVE)
    const lines = readFileSync(join(directory, "SHA256SUMS"), "utf8").trimEnd().split("\n")
    expect(lines).toHaveLength(11)
    for (const line of lines) {
      const match = /^([0-9a-f]{64}) {2}(\S+)$/u.exec(line)
      expect(match, line).not.toBeNull()
      // A bare name, so `sha256sum -c SHA256SUMS` passes in the download folder: no `./`, no directory.
      expect(match?.[2]).not.toContain("/")
      expect(match?.[1]).toBe(digest(`${match?.[2]}\n`))
    }
  })

  test("passes the check when it names every file, once, with its digest", () => {
    const directory = staged([...TWELVE])
    writeSums(directory, TWELVE)
    expect(sumsProblems(directory)).toEqual([])
  })

  test("reports a file the sums leaves out, which is the defect a host refuses", () => {
    const directory = staged([...TWELVE])
    writeSums(directory, TWELVE.filter(name => name !== "native.json"))
    expect(sumsProblems(directory)).toEqual(["native.json is in the folder and not in SHA256SUMS"])
  })

  test("reports a wrong digest, a self-entry, a directory and a file the sums names but the folder lacks", () => {
    const directory = staged([...TWELVE])
    writeSums(directory, TWELVE)
    const sums = readFileSync(join(directory, "SHA256SUMS"), "utf8")
    const wrong = sums.replace(/^[0-9a-f]{64} {2}native\.json$/mu, `${"0".repeat(64)}  native.json`)
    writeFileSync(join(directory, "SHA256SUMS"), `${wrong}${"0".repeat(64)}  SHA256SUMS\n`)
    const problems = sumsProblems(directory)
    expect(problems).toContain("native.json does not match its digest")
    expect(problems).toContain("SHA256SUMS names the sums file itself")

    const nested = staged([...TWELVE])
    writeSums(nested, TWELVE)
    writeFileSync(join(nested, "SHA256SUMS"), `${readFileSync(join(nested, "SHA256SUMS"), "utf8")}${"0".repeat(64)}  ./binary\n`)
    expect(sumsProblems(nested)).toContain("./binary is not a bare name")

    const missing = staged([...TWELVE])
    writeSums(missing, TWELVE)
    writeFileSync(join(missing, "SHA256SUMS"), `${readFileSync(join(missing, "SHA256SUMS"), "utf8")}${"0".repeat(64)}  absent.gz\n`)
    expect(sumsProblems(missing)).toContain("absent.gz is in SHA256SUMS and not in the folder")
  })

  test("reports a missing sums and refuses an empty folder", () => {
    expect(sumsProblems(staged([...TWELVE])).some(problem => problem.endsWith("SHA256SUMS is missing"))).toBe(true)
    expect(() => releaseNames(staged([]))).toThrow(/holds no release file/u)
  })
})
