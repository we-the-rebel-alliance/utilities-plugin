// The repository style, held in the repository itself: the README's sections, the MkDocs site with its docs job, and
// no legacy word in the prose a reader meets (principles' how-we-work/repository-style.md). The organisation's
// repository checker applies the same rules over the GitHub API; this test catches a regression before a push.
//
// Code is skipped, as the standard says: a published package or a cloud resource may keep an old name as an
// identifier, in code formatting.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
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
  readonly uses?: string
  readonly "with"?: Readonly<Record<string, unknown>>
  readonly permissions?: Readonly<Record<string, string>>
  readonly env?: Readonly<Record<string, string>>
  readonly steps?: readonly {
    readonly run?: string
    readonly uses?: string
    readonly env?: Readonly<Record<string, string>>
  }[]
}

type Workflow = {
  readonly jobs?: Readonly<Record<string, WorkflowJob>>
  readonly concurrency?: string | { readonly group?: string }
}

const workflow = (path: string) => parseYaml(read(path)) as Workflow

/** The org's reusable workflows, pinned to the commit this repository reviewed. */
const REUSABLE = "494b0603415be54b4028b4c33e4f64b1a3d98266"
const reusable = (name: string) => `we-the-rebel-alliance/.github/.github/workflows/${name}@${REUSABLE}`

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

  test("CI calls the org's reusable plugin CI on the public runner", () => {
    const plugin = workflow(".github/workflows/ci.yml").jobs?.["plugin"]
    expect(plugin?.uses).toBe(reusable("reusable-plugin-ci.yml"))
    expect(plugin?.["with"]).toMatchObject({ runner: "boxd-public", install: true })
  })

  test("the required check is named exactly ci, needs every job, and fails closed", () => {
    const jobs = workflow(".github/workflows/ci.yml").jobs ?? {}
    const ci = jobs["ci"]
    expect(ci?.name).toBe("ci")
    expect([ci?.needs ?? []].flat()).toEqual(expect.arrayContaining(["plugin", "native"]))
    expect(ci?.if ?? "").toMatch(/always\(\)/u)
    expect(ci?.steps?.some((step) => step.env?.["RESULTS"]?.includes("needs.*.result"))).toBe(true)
  })

  test("the native job builds the programs strictly before the gate, so nothing skips", () => {
    const native = workflow(".github/workflows/ci.yml").jobs?.["native"]
    expect(native?.["runs-on"]).toBe("boxd-public")
    expect(native?.env?.["REQUIRE_NATIVE"]).toBe("1")
    const scripts = (native?.steps ?? []).map((step) => step.run ?? "").join("\n")
    expect(scripts).toContain("npm run native:ensure")
    expect(scripts).toContain("npm run check")
  })

  test("the docs site builds strictly, and the Pages publish calls the reusable workflow", () => {
    expect(read("mkdocs.yml")).toMatch(/^strict: true$/mu)
    const pages = workflow(".github/workflows/docs.yml").jobs?.["pages"]
    expect(pages?.uses).toBe(reusable("reusable-docs-publish.yml"))
    expect(pages?.permissions).toEqual({ contents: "read", pages: "write", "id-token": "write" })
    expect(workflow(".github/workflows/docs.yml").jobs?.["pages"]?.["with"]).toMatchObject({ runner: "boxd-public" })
    expect(read(".github/workflows/docs.yml")).toMatch(/workflow_dispatch:/u)
  })

  test("no workflow that calls a reusable one repeats the concurrency group the callee holds", () => {
    // `reusable-docs-publish.yml` declares `concurrency: group: pages`, and the Pages call deadlocks when its caller
    // declares the same group: GitHub cancels the run at once. A calling workflow leaves concurrency to the callee.
    const pages = workflow(".github/workflows/docs.yml")
    expect(pages.jobs?.["pages"]?.uses).toBe(reusable("reusable-docs-publish.yml"))
    expect(pages.concurrency, "docs.yml repeats the reusable workflow's `pages` concurrency group").toBeUndefined()
  })

  test("the Release calls the reusable release workflow, which writes bare-name SHA256SUMS", () => {
    const release = workflow(".github/workflows/release.yml").jobs?.["release"]
    expect(release?.uses).toBe(reusable("reusable-plugin-release.yml"))
    expect(release?.permissions).toMatchObject({ contents: "write" })
    expect(release?.["with"]).toMatchObject({ runner: "boxd-public" })
    const attach = workflow(".github/workflows/release.yml").jobs?.["native"]
    expect(attach?.needs).toBe("release")
    expect(attach?.permissions).toMatchObject({ contents: "write", actions: "read" })
  })

  test("every org reusable workflow is pinned to the reviewed commit", () => {
    for (const path of [".github/workflows/ci.yml", ".github/workflows/docs.yml", ".github/workflows/release.yml"]) {
      for (const job of Object.values(workflow(path).jobs ?? {})) {
        if (!job.uses) continue
        expect(job.uses, `${path}: ${job.uses}`).toMatch(/^we-the-rebel-alliance\/\.github\/\.github\/workflows\/[a-z-]+\.yml@[a-f0-9]{40}$/u)
        expect(job.uses, `${path}: ${job.uses}`).toContain(`@${REUSABLE}`)
      }
    }
  })
})
