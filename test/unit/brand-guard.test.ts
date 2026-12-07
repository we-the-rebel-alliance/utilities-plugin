import { execFileSync } from "node:child_process"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { brandFindings, namesIn, removalProblems, selfTest } from "../../scripts/brand-guard.mjs"

const root = fileURLToPath(new URL("../../", import.meta.url))
/** The old product name, in pieces, so this test does not write it either. */
const BRAND = ["jel", "ly"].join("")

describe("the brand guard", () => {
  test("the self-test catches a planted name, a stale entry and a named path, and passes a clean file", () => {
    expect(() => selfTest()).not.toThrow()
  })

  test("a clean file passes and a planted name fails", () => {
    const clean = brandFindings(["src/clean.ts"], new Map(), () => "export const answer = 42\n")
    expect(clean).toEqual([])
    expect(namesIn("src/clean.ts", "function prune() {}\n")).toEqual(new Set())
    const planted = brandFindings(["src/planted.ts"], new Map(), () => `export const ${BRAND}Mode = true\n`)
    expect(planted).toEqual([{ file: "src/planted.ts", name: `${BRAND}mode`, reason: "not in the allowlist" }])
    expect(namesIn("src/planted.ts", `export const ${BRAND}Mode = true\n`)).toEqual(new Set([`${BRAND}mode`]))
  })

  test("a Rust lifetime is no string, and a YAML apostrophe swallows no later comment", () => {
    const rust = `fn f() -> &'static str { let s = "it's // ${BRAND}"; s }\n`
    expect(namesIn("src/a.rs", rust)).toEqual(new Set([BRAND]))
    const yaml = `note: O'Brien\nvalue: 'a # ${BRAND}'\n`
    expect(namesIn("a.yml", yaml)).toEqual(new Set([BRAND]))
  })

  test("the allowlist catches an entry the tree no longer writes", () => {
    const stale = new Map([["src/clean.ts", new Set([BRAND])]])
    expect(brandFindings(["src/clean.ts"], stale, () => "export const answer = 42\n")).toEqual([
      { file: "src/clean.ts", name: BRAND, reason: "the allowlist holds an entry the file no longer writes" },
    ])
  })

  test("the allowlist catches a file the tree no longer has", () => {
    const absent = new Map([["src/gone.ts", new Set([BRAND])]])
    expect(brandFindings(["src/clean.ts"], absent, () => "export const answer = 42\n")).toEqual([
      { file: "src/gone.ts", name: BRAND, reason: "the allowlist names a file the tree does not have" },
    ])
  })

  test("a brand in a file's path fails, not just one in its text", () => {
    expect(brandFindings([`src/${BRAND}.ts`], new Map(), () => "export {}\n")).toEqual([
      { file: `src/${BRAND}.ts`, name: `${BRAND}.ts`, reason: "in the path" },
    ])
  })

  test("a removeIn at or before this tree's version fails, and a group without one fails", () => {
    expect(removalProblems({ removeIn: {} }, "0.0.0")).toEqual([])
    expect(removalProblems({ removeIn: { old: "0.0.0" } }, "0.0.0")).toEqual(["old: removeIn 0.0.0 is already released (this tree is 0.0.0)"])
    expect(removalProblems({ removeIn: { later: "0.1.0", forever: "for ever" } }, "0.0.0")).toEqual([])
    expect(removalProblems({ removeIn: { none: "" } }, "0.0.0")).toEqual(["none: no removeIn"])
    expect(removalProblems({ removeIn: {}, allowed: { wave: { "src/a.ts": [BRAND] } } }, "0.0.0")).toEqual(["wave: allowed without removeIn"])
  })

  test("the command's own self-test exits zero", () => {
    const output = execFileSync(process.execPath, ["scripts/brand-guard.mjs", "--self-test"], { cwd: root, encoding: "utf8" })
    expect(output).toContain("brand-guard: self-test ok")
  })
})
