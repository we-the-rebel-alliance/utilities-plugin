// Greenfield means no dead code: an export that no other file imports is inventory, and the plugin's standard says
// delete rather than deprecate (AGENTS.md rule 11). This test reads the tree the way the bundler does: each file's
// `export` of a function, class, constant or type, against the files that actually import the module and name it.
//
// The reference has to be an import, not any mention. A comment, a string literal or a local declaration of the same
// name in an unrelated file says nothing about whether the export is used, and a text match would keep every dead
// export green. So the search runs over each file's `import ... from "<module>"` clauses and its dynamic `import()`
// of the module, and only there.
//
// A stub in `*.d.mts` declares the types of its `.mjs`; it is never counted as a reference, or a stub could keep a
// needless export alive for ever.
import { readFileSync } from "node:fs"
import { join, posix } from "node:path"
import { fileURLToPath } from "node:url"
import { execFileSync } from "node:child_process"
import { describe, expect, test } from "vitest"

const root = fileURLToPath(new URL("../../", import.meta.url))

/** Every file a person or a test could import, as the tree has it, committed or not. */
function sourceFiles(): string[] {
  return execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter(file => /\.(?:ts|mts|mjs)$/u.test(file))
    .filter(file => !file.startsWith("dist/") && !file.startsWith("node_modules/") && !file.startsWith("build/"))
}

/** The symbols a file exports. A stub declares none: it exists to type its own `.mjs`. */
function exportsOf(file: string, text: string): string[] {
  if (file.endsWith(".d.mts")) return []
  const found: string[] = []
  for (const match of text.matchAll(/^export\s+(?:declare\s+)?(?:default\s+)?(?:async\s+)?(?:function|const|let|var|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gmu)) {
    if (match[1]) found.push(match[1])
  }
  return found
}

/** A source path with no extension: `src/a.ts`, `src/a.mts` and a `src/a.js` specifier all name `src/a`. */
const stem = (path: string) => path.replace(/\.(?:d\.)?(?:ts|mts|mjs|js)$/u, "")

/** The names an import clause binds: a default, a namespace, and the braced list, wherever the braces sit. */
function bound(clause: string): Set<string> {
  const names = new Set<string>()
  const braced = /\{([\s\S]*?)\}/u.exec(clause)
  if (braced) {
    for (const item of (braced[1] ?? "").split(",")) {
      const original = item.trim().replace(/^type\s+/u, "").split(/\s+as\s+/u)[0]?.trim() ?? ""
      if (original !== "") names.add(original)
    }
  }
  // A namespace import (`import * as ns`) reaches every export through `ns`, so the module counts in full.
  if (/\*\s+as\s+\w+/u.test(clause)) names.add("*")
  // The default import is the clause before any brace or star: `import value, { a } from "m"`.
  const head = clause.replace(/\{[\s\S]*?\}/u, "").replace(/\*\s+as\s+\w+/u, "").replace(/,\s*$/u, "").trim()
  if (head !== "" && /^[A-Za-z_$][\w$]*$/u.test(head)) names.add(head)
  return names
}

/** Every module specifier a file names in an import, static or dynamic, with the names it brings from it. */
function imports(text: string): { specifier: string; names: Set<string> }[] {
  const found: { specifier: string; names: Set<string> }[] = []
  // A string import names no symbol, but it is still a use of the module, and an empty set says so. Matched first, so
  // it is consumed before any `from` clause can start on the same statement.
  for (const match of text.matchAll(/^\s*import\s*["']([^"']+)["']\s*;?[ \t]*$/gmu)) found.push({ specifier: match[1] ?? "", names: new Set() })
  // A `from` clause: the text between `import` and `from` is one statement's specifiers, so it never spans a newline
  // that begins another import. A braced list may wrap, so it is allowed lines of its own, up to the closing brace.
  for (const match of text.matchAll(/^\s*import\s+(?:type\s+)?(\{[^}]*\}|[^;\n]*?)\s*from\s*["']([^"']+)["']/gmu)) {
    found.push({ specifier: match[2] ?? "", names: bound(match[1] ?? "") })
  }
  for (const match of text.matchAll(/import\(\s*["']([^"']+)["']\s*\)/gu)) found.push({ specifier: match[1] ?? "", names: new Set() })
  return found
}

/** Whether a specifier from `from` resolves to the file that exports `name`, with `..` and `.` segments folded. */
function resolves(from: string, specifier: string, target: string): boolean {
  if (!specifier.startsWith(".")) return false
  const base = posix.normalize(posix.join(posix.dirname(from), specifier))
  return stem(base) === stem(target) || stem(`${base}/index`) === stem(target)
}

describe("the tree carries no dead export", () => {
  test("every export in src/ and scripts/ is imported by another file", () => {
    const files = sourceFiles()
    const texts = new Map(files.map(file => [file, readFileSync(join(root, file), "utf8")]))
    const unused: string[] = []
    for (const [file, text] of texts) {
      if (!file.startsWith("src/") && !file.startsWith("scripts/")) continue
      for (const name of exportsOf(file, text)) {
        const imported = [...texts].some(([other, body]) => {
          if (other === file || other.endsWith(".d.mts")) return false
          return imports(body).some(entry => resolves(other, entry.specifier, file) && (entry.names.has("*") || entry.names.has(name)))
        })
        if (!imported) unused.push(`${file}: ${name}`)
      }
    }
    expect(unused).toEqual([])
  })

  test("a side-effect import reaches its module but binds nothing, and does not swallow the next import", () => {
    const both = 'import "./side.js"\nimport Foo from "./other.js"\nexport const x = Foo\n'
    const entries = imports(both)
    const side = entries.find(entry => entry.specifier === "./side.js")
    // It is a use of `./side.js` (so that module is reached), but it names no symbol: it keeps no export alive.
    expect(side, "the side-effect import was not read").toBeDefined()
    expect(side!.names).toEqual(new Set())
    // The `from` clause after it still binds its own default, which a spanning match would have lost.
    expect(entries.find(entry => entry.specifier === "./other.js")?.names).toEqual(new Set(["Foo"]))
  })

  test("the check reads imports, not mentions, so a comment or a same-named local does not keep an export alive", () => {
    // The fixture proves the reference is an import: a mention in a comment and a local declaration of the same name
    // in another file leave the export unreached, and a real import reaches it.
    const mentions = '// import { alpha } from "./a.js"\nconst alpha = 1\nexport const beta = alpha\n'
    expect(imports(mentions).some(entry => entry.names.has("alpha"))).toBe(false)
    const real = 'import { alpha } from "./a.js"\nexport const beta = alpha\n'
    expect(imports(real).some(entry => entry.names.has("alpha"))).toBe(true)
    expect(imports('import * as all from "./a.js"\n').some(entry => entry.names.has("*"))).toBe(true)
    expect(resolves("src/b.ts", "./a.js", "src/a.ts")).toBe(true)
    expect(resolves("src/b.ts", "./a.js", "src/aa.ts")).toBe(false)
  })
})
