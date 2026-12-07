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
/** A brand at a word edge, with the characters a name, path or type uses after it. The third brand needs both edges,
 * so ordinary words such as `prune` stay out. */
const TOKEN = new RegExp(`(?:\\b(?:${BRANDS[0]}|${BRANDS[1]})[-\\w.+]*|\\b${BRANDS[2]}\\b[-\\w.+]*)`, "giu")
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

/** A Rust file with its comments dropped: a lifetime is no string, a double-quoted string keeps its text, and a raw
 * string is one whole string. */
function stripRust(text) {
  let out = ""
  let index = 0
  while (index < text.length) {
    const char = text[index]
    const next = text[index + 1]
    if (char === "/" && next === "/") {
      while (index < text.length && text[index] !== "\n") index += 1
      continue
    }
    if (char === "/" && next === "*") {
      let depth = 1
      index += 2
      while (index < text.length && depth > 0) {
        if (text[index] === "/" && text[index + 1] === "*") {
          depth += 1
          index += 2
        } else if (text[index] === "*" && text[index + 1] === "/") {
          depth -= 1
          index += 2
        } else index += 1
      }
      continue
    }
    const raw = /^r(#+)?"/u.exec(text.slice(index))
    if (raw) {
      const opener = raw[0].length
      out += text.slice(index, index + opener)
      index += opener
      const closer = `"${raw[1] ?? ""}`
      const found = text.indexOf(closer, index)
      if (found === -1) {
        out += text.slice(index)
        break
      }
      out += text.slice(index, found + closer.length)
      index = found + closer.length
      continue
    }
    if (char === '"') {
      out += char
      index += 1
      while (index < text.length) {
        const inner = text[index]
        out += inner
        if (inner === "\\" && index + 1 < text.length) {
          out += text[index + 1]
          index += 2
          continue
        }
        index += 1
        if (inner === '"') break
      }
      continue
    }
    out += char
    index += 1
  }
  return out
}

/** A YAML, TOML or shell file with its comments dropped. An apostrophe in a word opens no string, so `note: don't`
 * does not swallow a later line's `#`; a quote after a delimiter or whitespace does open one, and stays on its line. */
function stripHash(text) {
  let out = ""
  for (const line of text.split(/(?<=\n)/u)) {
    let cut = line.length
    let quote = null
    let index = 0
    while (index < line.length) {
      const char = line[index]
      if (quote !== null) {
        if (char === "\\" && quote === '"') {
          index += 2
          continue
        }
        if (char === quote) quote = null
        index += 1
        continue
      }
      if (char === "'" || char === '"') {
        const before = line.slice(0, index).trimEnd()
        const opens = before === "" || ":,[{(-=".includes(before.at(-1) ?? "") || (index > 0 && /\s/u.test(line[index - 1] ?? ""))
        if (opens) quote = char
        index += 1
        continue
      }
      if (char === "#") {
        const before = line.slice(0, index)
        const after = line[index + 1] ?? ""
        if (before.trim() === "" || " \t:-".includes(before.at(-1) ?? "") || after === "") {
          cut = index
          break
        }
      }
      index += 1
    }
    out += line.slice(0, cut).trimEnd() + (line.endsWith("\n") ? "\n" : "")
  }
  return out
}

/** Drop comments from one file, leaving strings alone, as its language writes them. */
export function withoutComments(file, text) {
  const extension = path.extname(file)
  if (extension === ".html") return text.replace(/<!--[\s\S]*?-->/gu, " ")
  if (extension === ".rs") return stripRust(text)
  if ([".yml", ".yaml", ".toml", ".sh", ".bash", ".zsh"].includes(extension)) return stripHash(text)
  const lineComment = extension === ".sql" ? "--" : "//"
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
  const present = new Set(files)
  for (const file of files) {
    const actual = namesIn(file, read(file))
    const permitted = allowed.get(file) ?? new Set()
    for (const name of actual) if (!permitted.has(name)) findings.push({ file, name, reason: pathNames(file).has(name) ? "in the path" : "not in the allowlist" })
    for (const name of permitted) if (!actual.has(name)) findings.push({ file, name, reason: "the allowlist holds an entry the file no longer writes" })
  }
  for (const [file, names] of allowed) {
    if (present.has(file)) continue
    for (const name of names) findings.push({ file, name, reason: "the allowlist names a file the tree does not have" })
  }
  return findings
}

/** The allowlist's own problems: a group with no removal, and a removal version the tree has already reached. */
export function removalProblems(document, current) {
  const problems = []
  const allowed = document.allowed ?? {}
  for (const task of Object.keys(allowed)) {
    if (typeof document.removeIn?.[task] !== "string" || document.removeIn[task] === "") problems.push(`${task}: allowed without removeIn`)
  }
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

/** Plant a banned name, a stale allowlist entry, a named path and two false positives, and fail unless each is caught. */
export function selfTest() {
  const cleanFile = "test/clean.ts"
  const cleanText = "export const answer = 42\n"
  const plantedFile = "test/planted.ts"
  const plantedText = `export const ${BRANDS[0]}Mode = true\n`
  const stale = new Map([[cleanFile, new Set([BRANDS[0]])]])
  if (brandFindings([cleanFile], new Map(), () => cleanText).length !== 0) throw new Error("a clean file failed")
  if (namesIn(cleanFile, "function prune() {}\n").size !== 0) throw new Error("an ordinary word containing a brand failed")
  if (!brandFindings([plantedFile], new Map(), () => plantedText).some(finding => finding.reason === "not in the allowlist")) throw new Error("a planted name passed")
  if (!brandFindings([cleanFile], stale, () => cleanText).some(finding => finding.reason.includes("no longer writes"))) throw new Error("a stale allowlist entry passed")
  const pathological = `src/${BRANDS[0]}.ts`
  if (!brandFindings([pathological], new Map(), () => "export {}\n").some(finding => finding.reason === "in the path")) throw new Error("a named path passed")
  const rust = `fn f() -> &'static str { let s = "it's // ${BRANDS[1]}"; s }\n`
  if (!namesIn("src/a.rs", rust).has(BRANDS[1])) throw new Error("a Rust lifetime hid a name")
  const yaml = `note: O'Brien\nvalue: 'a # ${BRANDS[1]}'\n`
  if (!namesIn("a.yml", yaml).has(BRANDS[1])) throw new Error("a YAML apostrophe hid a name")
  const absent = new Map([["src/gone.ts", new Set([BRANDS[0]])]])
  if (!brandFindings([cleanFile], absent, () => cleanText).some(finding => finding.reason.includes("tree does not have"))) throw new Error("an allowlist entry for an absent file passed")
  if (!removalProblems({ removeIn: {}, allowed: { wave: { [cleanFile]: [BRANDS[0]] } } }, "0.0.0").some(problem => problem.includes("allowed without removeIn"))) throw new Error("an orphan allowlist group passed")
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
