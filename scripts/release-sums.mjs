#!/usr/bin/env node
// Checks the release's `SHA256SUMS` over every asset the Release carries. The reusable release workflow writes the sums
// once, in `build`, over the packed tarball, `conformance.json` and the native files the caller's `extra-artifact` names;
// nothing rewrites it afterwards. This script is the rule a host applies to a finished Release: every digest matches,
// every file is named, and no name is left without a file (metal#452, utilities-plugin#67).
//
//   node scripts/release-sums.mjs <staging directory>
//   node scripts/release-sums.mjs --check <staging directory>   the same, named the way a reader expects
//
// A name is written bare, as `sha256sum` in the folder writes it, so `sha256sum -c SHA256SUMS` passes in the download
// folder. The sums never names itself, and never names a signature of itself: a host skips those two names, and a
// self-entry would be a digest of a file that changes as it is written.
import { createHash } from "node:crypto"
import { readFileSync, readdirSync, statSync } from "node:fs"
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

/** The problems with `directory/SHA256SUMS`, as sentences. An empty list means it names every file, once, correctly, and
 * names no file the folder lacks. */
export function sumsProblems(directory) {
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
  for (const name of named.keys()) {
    if (!names.includes(name)) problems.push(`${name} is in SHA256SUMS and not in the folder`)
  }
  return problems
}

function main() {
  const [first, second] = process.argv.slice(2)
  const directory = first === "--check" ? second : first
  if (!directory) throw new Error("usage: node scripts/release-sums.mjs [--check] <staging directory>")
  const problems = sumsProblems(directory)
  if (problems.length) throw new Error(problems.join("; "))
  console.log(`release-sums: SHA256SUMS names every one of the files (${releaseNames(directory).length}) in ${directory}`)
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main()
  } catch (error) {
    console.error(`release-sums: ${error.message}`)
    process.exit(1)
  }
}
