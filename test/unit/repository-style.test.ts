// The repository style, held in the repository itself: the README's sections, the MkDocs site with its docs job, and
// no legacy word in the prose a reader meets (principles' how-we-work/repository-style.md). The organisation's
// repository checker applies the same rules over the GitHub API; this test catches a regression before a push.
//
// Code is skipped, as the standard says: a published package or a cloud resource may keep an old name as an
// identifier, in code formatting.
import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, test } from "vitest"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")

/** The README's sections, in the standard's order. */
const SECTIONS = ["What it does", "Contract", "Highlights", "30-second start", "Documentation", "Development", "Release", "Licence"] as const

/** The five lines every README's contract has. */
const CONTRACT = ["For", "Not for", "Publishes", "Consumes", "Run by"] as const

/** The standard's legacy words, and what each one is. */
const LEGACY: readonly (readonly [RegExp, string])[] = [
  [/(?<![@\w-])joe-broadhead\/(?:opencode-[a-z0-9-]+|messaging|heyjelly-deploy|[a-z0-9-]+-plugin)\b/u, "an old repository path"],
  [/(?<![\w/@])opencode-mem(?:ory)?\b/u, "opencode-mem"],
  [/@joe-broadhead\/[a-z0-9-]+/u, "a package name outside code"],
  [/\bhey[- ]?jelly\b/iu, "HeyJelly"],
  [/\bJelly\b/u, "Jelly, capitalised"],
  [/\bParley\b/u, "Parley"],
  [/\bMneme\b/u, "Mneme"],
  [/\btoqan artifacts\b/iu, "toqan artifacts"],
  [/\b(?:split from|formerly|moved from|renamed from)\b/iu, "history"],
]

/** The README states what is true today: no decision or issue number and no plan. */
const HISTORY: readonly (readonly [RegExp, string])[] = [
  [/\bD\d{3,4}\b/u, "a decision number"],
  [/(?<![\w&])#\d+\b/u, "an issue or pull request number"],
]

/** The files the style holds, besides the README and the docs. */
const METADATA = ["mkdocs.yml", "AGENTS.md", "CONTRIBUTING.md", "SECURITY.md", "package.json"] as const

/** The text a reader meets: fenced code, HTML comments and inline code removed. */
function prose(text: string): string {
  return text
    .replace(/(```|~~~).*?\1/gsu, "")
    .replace(/<!--.*?-->/gsu, "")
    .replace(/`[^`\n]*`/gu, "")
}

/** Every Markdown file under a folder, at any depth. */
function markdownFiles(folder: string): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, folder))) {
    const path = `${folder}/${entry}`
    if (statSync(join(root, path)).isDirectory()) found.push(...markdownFiles(path))
    else if (entry.endsWith(".md")) found.push(path)
  }
  return found
}

type WorkflowJob = {
  readonly name?: string
  readonly "runs-on"?: string
  readonly needs?: string | readonly string[]
  readonly if?: string
  readonly steps?: readonly { readonly run?: string; readonly uses?: string }[]
}

type Workflow = { readonly jobs?: Readonly<Record<string, WorkflowJob>> }

const workflow = (path: string) => parseYaml(read(path)) as Workflow

/** The `run` scripts of a workflow's steps, in order across its jobs. */
function stepScripts(path: string): string[] {
  return Object.values(workflow(path).jobs ?? {}).flatMap((job) =>
    (job.steps ?? []).map((step) => (typeof step.run === "string" ? step.run : "")),
  )
}

/** The first step script and trimmed line that match the pattern, with the script's place in the workflow. */
function findLine(path: string, pattern: RegExp): { readonly at: number; readonly line: string } | undefined {
  const scripts = stepScripts(path)
  for (const [at, script] of scripts.entries()) {
    for (const line of script.split("\n")) {
      if (pattern.test(line.trim())) return { at, line: line.trim() }
    }
  }
  return undefined
}

describe("the repository style", () => {
  test("the README is titled with the product's name, not a package", () => {
    const title = /^#\s+(.+)$/mu.exec(prose(read("README.md")))?.[1]?.trim()
    expect(title).toBe("Utilities plugin for OpenCode")
  })

  test("the README has the standard's sections, in the standard's order", () => {
    const heads = [...prose(read("README.md")).matchAll(/^##\s+(.+)$/gmu)].map((match) => match[1]?.trim().toLowerCase() ?? "")
    const positions = SECTIONS.map((section) => {
      const at = heads.findIndex((head) => head.startsWith(section.toLowerCase()))
      expect(at, `the README has no \`## ${section}\` section`).toBeGreaterThanOrEqual(0)
      return at
    })
    expect(positions).toEqual([...positions].sort((a, b) => a - b))
  })

  test("the README's contract has its five lines, each with something to say", () => {
    const lines = prose(read("README.md")).split("\n")
    const start = lines.findIndex((line) => /^##\s+Contract\s*$/u.test(line))
    expect(start, "the README has no `## Contract` section").toBeGreaterThanOrEqual(0)
    const end = lines.findIndex((line, index) => index > start && /^##\s/u.test(line))
    const section = lines.slice(start + 1, end < 0 ? undefined : end).join("\n")
    for (const label of CONTRACT) {
      const line = new RegExp(`^\\s*[-*]\\s+\\*\\*${label}:\\*\\*(.*)$`, "mu").exec(section)
      expect(line, `the contract has no **${label}:** line`).not.toBeNull()
      expect(line?.[1]?.trim(), `the contract's **${label}:** line says nothing`).not.toBe("")
    }
  })

  test("the docs site states the contract in full under Reference", () => {
    const page = read("docs/reference/contract.md")
    for (const heading of CONTRACT) {
      expect(page, `docs/reference/contract.md has no \`## ${heading}\` section`).toMatch(
        new RegExp(`^## ${heading}\\s*$`, "mu"),
      )
    }
    const config = read("mkdocs.yml")
    const reference = config.slice(config.indexOf("\n  - Reference:"), config.indexOf("\n  - Development:"))
    expect(reference).toContain("- Contract: reference/contract.md")
  })

  test("the README says nothing that happened", () => {
    const text = prose(read("README.md"))
    for (const [pattern, what] of HISTORY) expect(text, `the README names ${what}`).not.toMatch(pattern)
  })

  test("the README names the released tag a consumer pins", () => {
    expect(read("README.md")).toMatch(/github:we-the-rebel-alliance\/utilities-plugin#v\d+\.\d+\.\d+/u)
  })

  test("every relative link in the README and the docs resolves", () => {
    const broken: string[] = []
    for (const page of ["README.md", ...markdownFiles("docs")]) {
      const text = prose(read(page))
      for (const match of text.matchAll(/\]\(([^)\s]+)\)/gu)) {
        const target = match[1] ?? ""
        if (/^[a-z][a-z0-9+.-]*:/iu.test(target) || target.startsWith("#")) continue
        const path = (target.split("#")[0] ?? "").split("?")[0] ?? ""
        if (path !== "" && !existsSync(resolve(root, dirname(page), path))) broken.push(`${page}: ${target}`)
      }
    }
    expect(broken).toEqual([])
  })

  test("no legacy word appears in the README, the metadata or the docs", () => {
    const paths = ["README.md", ...METADATA.filter((path) => existsSync(join(root, path))), ...markdownFiles("docs")]
    const found: string[] = []
    for (const path of paths) {
      const lines = prose(read(path)).split("\n")
      for (const [pattern, what] of LEGACY) {
        const at = lines.findIndex((line) => pattern.test(line))
        if (at >= 0) found.push(`${path}:${at + 1}: ${what}`)
      }
    }
    expect(found).toEqual([])
  })

  test("the site is MkDocs on the Material theme, with the four sections in its nav", () => {
    const config = read("mkdocs.yml")
    expect(config).toMatch(/name: material/u)
    expect(config).toMatch(/site_url: https:\/\/we-the-rebel-alliance\.github\.io\/utilities-plugin\//u)
    for (const section of ["Getting started", "Guides", "Reference", "Development"]) {
      expect(config, `mkdocs.yml has no ${section} section`).toMatch(new RegExp(`\\n  - ${section}:`, "u"))
    }
    expect(read("docs/index.md").length).toBeGreaterThan(0)
  })

  test("the nav holds every docs page and names no page that is absent", () => {
    const config = read("mkdocs.yml")
    const nav = config.slice(config.indexOf("\nnav:\n"))
    const named = [...nav.matchAll(/:\s*([\w./-]+\.md)\s*$/gmu)].map((match) => match[1] ?? "")
    expect(named.length).toBeGreaterThan(0)
    for (const path of named) expect(existsSync(join(root, "docs", path)), `mkdocs.yml's nav names docs/${path}, which is absent`).toBe(true)
    for (const path of markdownFiles("docs")) {
      const relative = path.slice("docs/".length)
      expect(config, `mkdocs.yml's nav does not list ${relative}`).toContain(`: ${relative}`)
    }
  })

  test("every documentation requirement is pinned", () => {
    const requirements = read("docs/requirements.txt")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "" && !line.startsWith("#"))
    expect(requirements.length).toBeGreaterThan(0)
    expect(requirements.filter((line) => !line.includes("=="))).toEqual([])
  })

  test("the docs job builds the site with --strict on the public runner", () => {
    const docs = workflow(".github/workflows/ci.yml").jobs?.["docs"]
    expect(docs).toBeDefined()
    expect(docs?.["runs-on"]).toBe("boxd-public")
    expect(docs?.steps?.some((step) => step.run?.includes("mkdocs build --strict"))).toBe(true)
  })

  test("the required check is named ci, and it fails when the docs job does", () => {
    const ci = workflow(".github/workflows/ci.yml").jobs?.["ci"]
    expect(ci?.name).toBe("ci")
    expect([ci?.needs ?? []].flat()).toContain("docs")
    expect(ci?.if ?? "").toMatch(/!cancelled\(\)/u)
    expect(ci?.steps?.some((step) => step.run?.includes("needs.docs.result"))).toBe(true)
  })

  test("the Pages deploy is held to a push to master", () => {
    const deploy = workflow(".github/workflows/docs.yml").jobs?.["deploy"]
    expect(deploy).toBeDefined()
    expect(deploy?.["runs-on"]).toBe("boxd-public")
    expect(deploy?.if).toBe("github.event_name == 'push' && github.ref == 'refs/heads/master'")
    expect(deploy?.steps?.some((step) => step.uses?.startsWith("actions/deploy-pages@"))).toBe(true)
  })

  test("the Release's SHA256SUMS names bare files, so sha256sum -c passes on a download", () => {
    const write = findLine(".github/workflows/release.yml", /sha256sum\b.*> .*SHA256SUMS\)?$/u)
    expect(write, "release.yml writes no SHA256SUMS").toBeDefined()
    expect(write?.line, "release.yml writes SHA256SUMS with a folder in each name").toBe(
      "(cd release && sha256sum ./*.tgz ./conformance.json > SHA256SUMS)",
    )
    const check = findLine(".github/workflows/release.yml", /sha256sum -c SHA256SUMS\)?$/u)
    expect(check, "release.yml does not check SHA256SUMS").toBeDefined()
    expect(check?.line, "release.yml checks SHA256SUMS somewhere else").toBe("(cd release && sha256sum -c SHA256SUMS)")
    expect(check?.at, "release.yml checks SHA256SUMS before it writes them").toBeGreaterThan(write?.at ?? -1)

    const directory = mkdtempSync(join(tmpdir(), "release-sums-"))
    const download = mkdtempSync(join(tmpdir(), "release-download-"))
    try {
      mkdirSync(join(directory, "release"))
      writeFileSync(join(directory, "release", "utilities-plugin-0.0.1.tgz"), "the tarball")
      writeFileSync(join(directory, "release", "conformance.json"), "{}\n")
      execFileSync("bash", ["-c", `set -euo pipefail\n${write?.line}\n${check?.line}`], { cwd: directory, stdio: "pipe" })
      const sums = readFileSync(join(directory, "release", "SHA256SUMS"), "utf8").trim().split("\n")
      expect(sums.length, "SHA256SUMS does not name both release files").toBe(2)
      for (const line of sums) {
        const name = line.split(/\s+/u).slice(1).join(" ")
        expect(name, `SHA256SUMS names ${name}, not a file beside it`).toMatch(/^\.\/[^/]+$/u)
      }
      for (const file of ["utilities-plugin-0.0.1.tgz", "conformance.json", "SHA256SUMS"]) {
        copyFileSync(join(directory, "release", file), join(download, file))
      }
      execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: download, stdio: "pipe" })
    } finally {
      rmSync(directory, { recursive: true, force: true })
      rmSync(download, { recursive: true, force: true })
    }
  })
})
