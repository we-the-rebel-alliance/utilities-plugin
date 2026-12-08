// The release's SHA256SUMS covers every asset the Release carries. The reusable release workflow writes it over the
// tarball and `conformance.json`; `attach` adds `native.json` and the native programs, so it rewrites the sums over all
// of them with this script. A host refuses a Release that carries a file its sums does not name (metal#452,
// utilities-plugin#67), so the rule is held here as well as in the workflow.
import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterEach, describe, expect, test } from "vitest"
import { NOT_SUMMED, releaseNames, sumsProblems, sumsText } from "../../scripts/release-sums.mjs"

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

/** The twelve files a Release with a native run carries. */
const TWELVE = [
  "we-the-rebel-alliance-utilities-plugin-0.0.9.tgz",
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
    const lines = sumsText(directory).trimEnd().split("\n")
    expect(lines).toHaveLength(11)
    for (const line of lines) {
      const match = /^([0-9a-f]{64}) {2}(\S+)$/u.exec(line)
      expect(match, line).not.toBeNull()
      // A bare name, so `sha256sum -c SHA256SUMS` passes in the download folder: no `./`, no directory.
      expect(match?.[2]).not.toContain("/")
      expect(match?.[1]).toBe(digest(`${match?.[2]}\n`))
    }
  })

  test("is sorted, so two runs over the same bytes write the same file", () => {
    const directory = staged([...TWELVE, "SHA256SUMS"])
    const text = sumsText(directory)
    const names = text.trimEnd().split("\n").map(line => line.slice(66))
    expect(names).toEqual([...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)))
    repeat(directory, text)
    expect(sumsText(directory)).toBe(text)
  })

  test("passes the check when it names every file, once, with its digest", () => {
    const directory = staged([...TWELVE])
    writeFileSync(join(directory, "SHA256SUMS"), sumsText(directory))
    expect(sumsProblems(directory)).toEqual([])
  })

  test("reports a file the sums leaves out, which is the defect a host refuses", () => {
    const directory = staged([...TWELVE])
    const lines = sumsText(directory).trimEnd().split("\n")
    writeFileSync(join(directory, "SHA256SUMS"), `${lines.filter(line => !line.endsWith("native.json")).join("\n")}\n`)
    expect(sumsProblems(directory)).toEqual(["native.json is in the folder and not in SHA256SUMS"])
  })

  test("reports a wrong digest, a self-entry, a directory and a file the sums names but the folder lacks", () => {
    const directory = staged([...TWELVE])
    const lines = sumsText(directory).trimEnd().split("\n")
    const wrong = lines.map(line => (line.endsWith("native.json") ? `${"0".repeat(64)}  native.json` : line))
    writeFileSync(join(directory, "SHA256SUMS"), `${wrong.join("\n")}\n${"0".repeat(64)}  SHA256SUMS\n`)
    const problems = sumsProblems(directory)
    expect(problems).toContain("native.json does not match its digest")
    expect(problems).toContain("SHA256SUMS names the sums file itself")

    const nested = staged([...TWELVE])
    writeFileSync(join(nested, "SHA256SUMS"), `${sumsText(nested).trimEnd()}\n${"0".repeat(64)}  ./binary\n`)
    expect(sumsProblems(nested)).toContain("./binary is not a bare name")

    const missing = staged([...TWELVE])
    writeFileSync(join(missing, "SHA256SUMS"), `${sumsText(missing).trimEnd()}\n${"0".repeat(64)}  absent.gz\n`)
    expect(sumsProblems(missing)).toContain("absent.gz is in SHA256SUMS and not in the folder")
  })

  test("reports a missing sums and refuses an empty folder", () => {
    expect(sumsProblems(staged([...TWELVE])).some(problem => problem.endsWith("SHA256SUMS is missing"))).toBe(true)
    expect(() => releaseNames(staged([]))).toThrow(/holds no release file/u)
  })
})

/** Writes the sums again, so the sorted-order test compares a second run to the first. */
function repeat(directory: string, text: string) {
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, "SHA256SUMS"), text)
  expect(readFileSync(join(directory, "SHA256SUMS"), "utf8")).toBe(text)
}
