#!/usr/bin/env node
/**
 * The brand guard (principles#169): every runtime file outside tests, fixtures, docs, history, evals, scripts and CI
 * config is read, its comments are dropped, and every product-brand name it writes must be named in
 * `scripts/brand-allowlist.json`. A name the allowlist does not hold fails, and an entry the tree no longer writes
 * fails too, so the allowlist can only fall. This repository names no product, so its allowlist is empty.
 *
 *   node scripts/brand-guard.mjs              check the tree
 *   node scripts/brand-guard.mjs --self-test  plant a name and a stale entry, and prove both fail
 *   node scripts/brand-guard.mjs --json       print the findings as JSON
 */
import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"

const ROOT = path.resolve(import.meta.dirname, "..")
const ALLOWLIST = path.join(ROOT, "scripts", "brand-allowlist.json")
const EXTENSIONS = new Set([".js", ".mjs", ".cjs", ".ts", ".tsx", ".jsx", ".json", ".html", ".sql", ".yml", ".yaml", ".sh", ".rs", ".toml"])
/** Tests, fixtures, docs, history, evals, scripts and CI config are not runtime. */
const EXCEPT_DIRS = new Set(["test", "tests", "docs", "evals", "scripts", "bench", ".github", "node_modules", "fixtures", "stub", "vendor", ".git", "dist", "build", "site", "coverage", "target"])
const EXCEPT_FILES = new Set(["CHANGELOG.md", "package-lock.json", "Cargo.lock"])
/** The product brands this repository must never carry, written in pieces so the guard does not name them itself. */
const BRANDS = [["jel", "ly"].join(""), ["to", "qan"].join(""), ["ru", "ne"].join("")]
/** A token starts with a product brand and holds the characters a name, path or type uses. */
const TOKEN = new RegExp(`(?:${BRANDS.join("|")})[-\\w.+]*`, "giu")
const VERSION = /^\d+\.\d+\.\d+$/u

/** Every tracked runtime file, in sorted order, including a new file not yet committed. */
export function runtimeFiles(root = ROOT) {
  return execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .filter((file) => existsSync(path.join(root, file)))
    .filter((file) => !file.split("/").some((part) => EXCEPT_DIRS.has(part)))
    .filter((file) => !EXCEPT_FILES.has(file))
    .filter((file) => EXTENSIONS.has(path.extname(file)))
    .sort()
}

/** Drop comments from one file, leaving strings alone. */
export function withoutComments(file, text) {
  const extension = path.extname(file)
  if (extension === ".html") return text.replace(/<!--[\s\S]*?-->/gu, " ")
  const lineComment = extension === ".sql" ? "--" : "//"
  const hashComment = extension === ".yml" || extension === ".yaml" || extension === ".sh" || extension === ".toml"
  let out = ""
  let index = 0
  let block = false
  let line = false
  let quote = null
  while (index < text.length) {
    const char = text[index]
    const next = text[index + 1]
    if (line) {
      if (char === "\n") {
        line = false
        out += char
      }
      index += 1
      continue
    }
    if (block) {
      if (char === "*" && next === "/") {
        block = false
        index += 2
      } else {
        index += 1
      }
      continue
    }
    if (quote) {
      out += char
      if (char === "\\") {
        out += text[index + 1] ?? ""
        index += 2
        continue
      }
      if (char === quote) quote = null
      index += 1
      continue
    }
    if (char === '"' || char === "'" || char === "`") {
      quote = char
      out += char
      index += 1
      continue
    }
    if (char === "/" && next === "*" && extension !== ".html") {
      block = true
      index += 2
      continue
    }
    if (lineComment === "//" && char === "/" && next === "/") {
      line = true
      index += 2
      continue
    }
    if (lineComment === "--" && char === "-" && next === "-") {
      line = true
      index += 2
      continue
    }
    if (hashComment && char === "#") {
      line = true
      index += 1
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** The product-brand names a file writes in its path, lower-cased, once each. */
function pathNames(file) {
  const found = new Set()
  for (const match of file.matchAll(TOKEN)) found.add(match[0].toLowerCase())
  return found
}

/** The product-brand names a file writes, lower-cased, once each, in its path and its text. */
export function namesIn(file, text) {
  const found = pathNames(file)
  for (const match of withoutComments(file, text).matchAll(TOKEN)) found.add(match[0].toLowerCase().replace(/\.+$/u, ""))
  return found
}

/** The allowlist, flattened to `file -> Set(names)`. */
export function readAllowlist(file = ALLOWLIST) {
  const document = JSON.parse(readFileSync(file, "utf8"))
  const allowed = new Map()
  for (const files of Object.values(document.allowed ?? {})) {
    for (const [name, names] of Object.entries(files)) {
      if (!Array.isArray(names) || names.some(entry => typeof entry !== "string")) throw new Error(`brand allowlist: ${name} holds an entry that is not a name`)
      const known = allowed.get(name) ?? new Set()
      for (const entry of names) known.add(entry.toLowerCase())
      allowed.set(name, known)
    }
  }
  return allowed
}

/** Every name a file writes that the allowlist does not name for it, and every entry the tree no longer writes. */
export function brandFindings(files, allowed, read = file => readFileSync(path.join(ROOT, file), "utf8")) {
  const findings = []
  for (const file of files) {
    const actual = namesIn(file, read(file))
    const permitted = allowed.get(file) ?? new Set()
    for (const name of actual) if (!permitted.has(name)) findings.push({ file, name, reason: pathNames(file).has(name) ? "in the path" : "not in the allowlist" })
    for (const name of permitted) if (!actual.has(name)) findings.push({ file, name, reason: "the allowlist holds an entry the file no longer writes" })
  }
  return findings
}

/** The allowlist's removal names that no longer hold: a version the tree has already reached. */
export function removalProblems(document, current) {
  const problems = []
  for (const [task, removeIn] of Object.entries(document.removeIn ?? {})) {
    if (typeof removeIn !== "string" || removeIn === "") {
      problems.push(`${task}: no removeIn`)
      continue
    }
    if (removeIn === "for ever" || !VERSION.test(removeIn)) continue
    const [at, now] = [removeIn.split(".").map(Number), current.split(".").map(Number)]
    if (at[0] < now[0] || (at[0] === now[0] && (at[1] < now[1] || (at[1] === now[1] && at[2] <= now[2])))) {
      problems.push(`${task}: removeIn ${removeIn} is already released (this tree is ${current})`)
    }
  }
  return problems
}

/** Plant a banned name, a stale allowlist entry and a pathological path, and fail unless each is caught. */
export function selfTest() {
  const cleanFile = "test/clean.ts"
  const cleanText = "export const answer = 42\n"
  const plantedFile = "test/planted.ts"
  const plantedText = `export const ${BRANDS[0]}Mode = true\n`
  const stale = new Map([[cleanFile, new Set([BRANDS[0]])]])
  if (brandFindings([cleanFile], new Map(), () => cleanText).length !== 0) throw new Error("a clean file failed")
  if (!brandFindings([plantedFile], new Map(), () => plantedText).some(finding => finding.reason === "not in the allowlist")) throw new Error("a planted name passed")
  if (!brandFindings([cleanFile], stale, () => cleanText).some(finding => finding.reason.includes("no longer writes"))) throw new Error("a stale allowlist entry passed")
  const pathological = `src/${BRANDS[0]}.ts`
  if (!brandFindings([pathological], new Map(), () => "export {}\n").some(finding => finding.reason === "in the path")) throw new Error("a named path passed")
  const released = removalProblems({ removeIn: { old: "0.0.1" } }, "0.0.2")
  if (released.length !== 1) throw new Error("a released removeIn passed")
  console.log("brand-guard: self-test ok")
}

if (import.meta.url === `file://${process.argv[1]}`) {
  if (process.argv.includes("--self-test")) {
    selfTest()
  } else {
    const files = runtimeFiles()
    const findings = brandFindings(files, readAllowlist())
    const document = JSON.parse(readFileSync(ALLOWLIST, "utf8"))
    const version = JSON.parse(readFileSync(path.join(ROOT, "package.json"), "utf8")).version
    const problems = removalProblems(document, version)
    if (process.argv.includes("--json")) console.log(JSON.stringify({ findings, problems }, null, 2))
    else if (findings.length === 0 && problems.length === 0) console.log(`brand-guard: ok (${files.length} runtime files)`)
    else {
      for (const problem of problems) console.error(`brand-guard: ${problem}`)
      if (findings.length > 0) console.error(`brand-guard: ${findings.length} finding(s)`)
      for (const finding of findings) console.error(`${finding.file}: ${finding.name}: ${finding.reason}`)
    }
    process.exitCode = findings.length === 0 && problems.length === 0 ? 0 : 1
  }
}
