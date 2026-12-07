#!/usr/bin/env node
// Writes and checks the release's `SHA256SUMS` over every asset the Release carries. The reusable release workflow
// writes the sums over the packed tarball and `conformance.json` only; the `attach` job then adds `native.json` and the
// native programs, and calls this so the published sums names all of them. A host that keeps nothing when a release
// carries a file its sums does not name (metal#452, utilities-plugin#67) installs such a release.
//
//   node scripts/release-sums.mjs <staging directory>     write SHA256SUMS over every file in the directory
//   node scripts/release-sums.mjs --check <staging dir>   check SHA256SUMS: every digest, and no file left unnamed
//   node scripts/release-sums.mjs --check-present <dir>   check the files that are there: each is named, and matches
//
// `--check` is the rule a host applies to a finished Release. `--check-present` is the weaker check a re-run needs: the
// sums of the last attempt names native files that this attempt has not fetched yet, and those names are not a fault.
//
// A name is written bare, as `sha256sum` in the folder writes it, so `sha256sum -c SHA256SUMS` passes in the download
// folder. The sums never names itself, and never names a signature of itself: a host skips those two names, and a
// self-entry would be a digest of a file that changes as it is written.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"

/** The names a release's sums never carries: the sums file, and a signature of it. */
export const NOT_SUMMED = ["SHA256SUMS", "SHA256SUMS.minisig"]

/** Byte order, as `LC_ALL=C sort` orders it: every release asset name is ASCII, so code units are bytes. */
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0)

/** The digest of one file, as `sha256sum` writes it. */
const digestOf = path => createHash("sha256").update(readFileSync(path)).digest("hex")

/** Every file the sums must name, by bare name, in byte order. */
export function releaseNames(directory) {
  const names = readdirSync(directory)
    .filter(name => !NOT_SUMMED.includes(name))
    .filter(name => statSync(join(directory, name)).isFile())
    .sort(byName)
  if (!names.length) throw new Error(`${directory} holds no release file`)
  return names
}

/** `sha256sum` output over the directory's files: one `<digest>  <name>` line each, sorted, bare names found in the folder. */
export function sumsText(directory) {
  const lines = releaseNames(directory).map(name => `${digestOf(join(directory, name))}  ${name}`)
  return `${lines.join("\n")}\n`
}

/** The problems with `directory/SHA256SUMS`, as sentences. An empty list means it names every file, once, correctly.
 * With `requireEveryFile: false` a file the folder lacks is not a problem: a re-run's sums names native files that this
 * attempt has not fetched yet. A named file that is in the folder must still match, and a file in the folder must still
 * be named. */
export function sumsProblems(directory, { requireEveryFile = true } = {}) {
  const path = join(directory, "SHA256SUMS")
  let text
  try {
    text = readFileSync(path, "utf8")
  } catch {
    return [`${path} is missing`]
  }
  const names = releaseNames(directory)
  const problems = []
  const named = new Map()
  for (const line of text.split("\n")) {
    if (line === "") continue
    const match = /^([0-9a-f]{64}) {2}(\S.*)$/.exec(line)
    if (!match) {
      problems.push(`a line is not sha256sum output: ${JSON.stringify(line)}`)
      continue
    }
    const [, digest, name] = match
    if (name.includes("/") || name.includes("\\")) problems.push(`${name} is not a bare name`)
    if (NOT_SUMMED.includes(name)) problems.push(`${name} names the sums file itself`)
    if (named.has(name)) problems.push(`${name} is named twice`)
    named.set(name, digest)
  }
  for (const name of names) {
    const digest = named.get(name)
    if (digest === undefined) {
      problems.push(`${name} is in the folder and not in SHA256SUMS`)
      continue
    }
    if (digest !== digestOf(join(directory, name))) problems.push(`${name} does not match its digest`)
  }
  if (requireEveryFile) {
    for (const name of named.keys()) {
      if (!names.includes(name)) problems.push(`${name} is in SHA256SUMS and not in the folder`)
    }
  }
  return problems
}

function main() {
  const [first, second] = process.argv.slice(2)
  const write = first !== "--check" && first !== "--check-present"
  const directory = write ? first : second
  if (!directory) throw new Error("usage: node scripts/release-sums.mjs [--check|--check-present] <staging directory>")
  if (write) writeFileSync(join(directory, "SHA256SUMS"), sumsText(directory))
  const problems = sumsProblems(directory, { requireEveryFile: first !== "--check-present" })
  if (problems.length) throw new Error(problems.join("; "))
  const count = releaseNames(directory).length
  const what = first === "--check-present" ? "names every file that is there" : "names every one of the files"
  console.log(`release-sums: SHA256SUMS ${what} (${count}) in ${directory}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main()
  } catch (error) {
    console.error(`release-sums: ${error.message}`)
    process.exit(1)
  }
}
