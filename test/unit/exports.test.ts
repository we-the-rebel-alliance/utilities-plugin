// Greenfield means no dead code: an export that nothing imports and that its own file does not reach is inventory, and
// the plugin's standard says delete rather than deprecate (AGENTS.md rule 11). This test reads the tree the way a reader
// does: every `export` of a function, class, constant or type in `src/` and `scripts/`, against every other file that
// could import it, the tests and the type stubs included.
//
// A stub in `*.d.mts` only types what its `.mjs` already exports, so it is never counted as a reference: a stub cannot
// keep a name alive, or every needless export would be kept by one.
import { readFileSync } from "node:fs"
import { join } from "node:path"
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

/** Whether any file other than the export's own reaches the name. A type stub only describes, so it never counts. */
function reached(name: string, file: string, texts: ReadonlyMap<string, string>): boolean {
  const pattern = new RegExp(`\\b${name.replaceAll("$", "\\$")}\\b`, "u")
  for (const [other, text] of texts) {
    if (other !== file && !other.endsWith(".d.mts") && pattern.test(text)) return true
  }
  return false
}

describe("the tree carries no dead export", () => {
  test("every export in src/ and scripts/ is reached from another file", () => {
    const files = sourceFiles()
    const texts = new Map(files.map(file => [file, readFileSync(join(root, file), "utf8")]))
    const unused: string[] = []
    for (const [file, text] of texts) {
      if (!file.startsWith("src/") && !file.startsWith("scripts/")) continue
      for (const name of exportsOf(file, text)) {
        if (!reached(name, file, texts)) unused.push(`${file}: ${name}`)
      }
    }
    expect(unused).toEqual([])
  })
})
