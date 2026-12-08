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

/** The standard's legacy words, and what each one is. A brand is written in two pieces, so this guard does not itself
 * carry the word it refuses. */
const OLD_APP = ["jel", "ly"].join("")
const OLD_APP_TITLE = ["Jel", "ly"].join("")
const OLD_PLATFORM = ["to", "qan"].join("")
const OLD_FACE = ["ru", "ne"].join("")
const LEGACY: readonly (readonly [RegExp, string])[] = [
  [new RegExp(`(?<![@\\w-])joe-broadhead\\/(?:opencode-[a-z0-9-]+|messaging|hey${OLD_APP}-deploy|[a-z0-9-]+-plugin)\\b`, "u"), "an old repository path"],
  [/(?<![\w/@])opencode-mem(?:ory)?\b/u, "opencode-mem"],
  [/@joe-broadhead\/[a-z0-9-]+/u, "a package name outside code"],
  [new RegExp(`\\bhey[- ]?${OLD_APP}\\b`, "iu"), "the old app name"],
  [new RegExp(`\\b${OLD_APP_TITLE}\\b`, "u"), "the old app name, capitalised"],
  [/\bParley\b/u, "Parley"],
  [/\bMneme\b/u, "Mneme"],
  [new RegExp(`\\b${OLD_PLATFORM} artifacts\\b`, "iu"), "the old product's name"],
  [/\b(?:split from|formerly|moved from|renamed from)\b/iu, "history"],
]

/** A brand word, in any case, wherever it appears. */
const BRAND = new RegExp(`\\b(?:${OLD_APP}|${OLD_PLATFORM}|${OLD_FACE})\\b`, "iu")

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

/** Every file under a folder, at any depth, skipping the generated and installed directories. */
function repositoryFiles(folder = ".", skip = new Set([".git", "node_modules", "dist", "site", ".venv", "target"])): string[] {
  const found: string[] = []
  for (const entry of readdirSync(join(root, folder), { withFileTypes: true })) {
    if (skip.has(entry.name)) continue
    const path = folder === "." ? entry.name : `${folder}/${entry.name}`
    if (entry.isDirectory()) found.push(...repositoryFiles(path, skip))
    else if (entry.isFile()) found.push(path)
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
const REUSABLE = "9845d9676dc7424f09171cec82ebefa97e77b88a"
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

  test("no brand word appears anywhere in the repository's text", () => {
    const text = new Set([".md", ".ts", ".tsx", ".js", ".mjs", ".json", ".yml", ".yaml", ".sh", ".toml", ".css", ".html"])
    const found: string[] = []
    for (const path of repositoryFiles()) {
      if (path === "package-lock.json") continue
      if (![...text].some(extension => path.endsWith(extension))) continue
      const lines = read(path).split("\n")
      for (const [index, line] of lines.entries()) if (BRAND.test(line)) found.push(`${path}:${index + 1}`)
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
    for (const path of markdownFiles("docs").filter(path => !path.startsWith("docs/fonts/"))) {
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
    expect([ci?.needs ?? []].flat()).toEqual(expect.arrayContaining(["plugin", "native", "brand"]))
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
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const release = jobs["release"]
    expect(release?.uses).toBe(reusable("reusable-plugin-release.yml"))
    expect(release?.permissions).toMatchObject({ contents: "write" })
    expect(release?.["with"]).toMatchObject({ runner: "boxd-public" })
    // The reusable workflow creates the Release. The other jobs only stage and attach extra assets, and never run a
    // release command of their own.
    const attach = jobs["attach"]
    expect(attach?.needs).toEqual(expect.arrayContaining(["release", "native"]))
    expect(attach?.permissions).toMatchObject({ contents: "write" })
    const verify = jobs["verify"]
    expect(verify?.needs).toEqual(expect.arrayContaining(["release"]))
    expect((verify?.steps ?? []).map(step => step.run ?? "").join("\n")).toContain("sha256sum -c SHA256SUMS")
    for (const [name, job] of Object.entries(jobs)) {
      const runs = (job.steps ?? []).map(step => step.run ?? "").join("\n")
      expect(runs, `${name} creates the Release itself`).not.toMatch(/gh release create|npm publish/u)
    }
  })

  test("the brand job runs the guard and its self-test", () => {
    const jobs = workflow(".github/workflows/ci.yml").jobs ?? {}
    expect([jobs["ci"]?.needs ?? []].flat()).toContain("brand")
    const runs = (jobs["brand"]?.steps ?? []).map(step => step.run ?? "").join("\n")
    expect(runs).toContain("scripts/brand-guard.mjs --self-test")
    expect(runs).toContain("scripts/brand-guard.mjs")
  })

  test("the docs site sets code in OpenMono, self-hosted and pinned by SHA-256", () => {
    expect(read("mkdocs.yml")).toMatch(/^\s{2}font: false$/mu)
    const css = read("docs/stylesheets/extra.css")
    expect(css).toContain('--md-code-font: "OpenMono"')
    const faces: readonly (readonly [string, string])[] = [
      ["OpenMono-Regular.woff2", "ad22946d643f79cd1e25e2df49f69b129ea9f720bdb9fb8019c1fa6a42894aa1"],
      ["OpenMono-Italic.woff2", "d990e6fe61dcd5778e145165e3c2e8c413b4bcb042762ccaab85a150b26bf25d"],
      ["OpenMono-SemiBold.woff2", "a1cd79ec9f6224e1bf867b9fb4af90360556ed81b35a60e73e4550a35c7efbfb"],
      ["OpenMono-Bold.woff2", "7d1023ccfa1a01bf78d41198f9b34eccb872a89811812bbbfb9b63a67c9ad575"],
    ]
    const attribution = read("docs/fonts/openmono/ATTRIBUTION.md")
    for (const [face, sum] of faces) {
      expect(existsSync(join(root, "docs/fonts/openmono", face)), face).toBe(true)
      expect(css, face).toContain(`url("../fonts/openmono/${face}")`)
      expect(attribution, face).toContain(sum)
    }
    expect(attribution).toContain("anomalyco/openmono")
    expect(read("docs/fonts/openmono/OFL.txt")).toContain("SIL Open Font License")
  })

  test("native staging and attach use the same exact-file directory and verify it", () => {
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const stage = (jobs["native"]?.steps ?? []).find(step => step.run?.includes("attach-native.mjs"))
    expect(stage?.env?.["GH_TOKEN"]).toBeDefined()
    expect(stage?.run).toContain('--out "$RUNNER_TEMP/native-files/native"')
    expect(stage?.run).toContain('cp manifest/native.json "$RUNNER_TEMP/native-files/native.json"')
    expect(stage?.run).toContain('scripts/release-assets.mjs "$RUNNER_TEMP/native-files/native"')
    const attach = (jobs["attach"]?.steps ?? []).map(step => step.run ?? "").join("\n")
    expect(attach).toContain('cp "$RUNNER_TEMP/native-files/native.json" manifest/native.json')
    expect(attach).toContain('mapfile -t files < <(node scripts/release-assets.mjs "$RUNNER_TEMP/native-files/native")')
    expect(attach).toContain(`cp "\${files[@]}" "$stage/"`)
    expect(attach).not.toContain("native-files/*")
  })

  test("the attach job rewrites SHA256SUMS over every asset, and uploads it before the files it names", () => {
    // metal keeps nothing when a release carries a file its SHA256SUMS does not name (metal#452, utilities-plugin#67).
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const attach = (jobs["attach"]?.steps ?? []).map(step => step.run ?? "").join("\n")
    // The files the reusable workflow published come back into one folder first, and are checked before the rewrite. The
    // check covers the files that are there, because a re-run's sums already names the native files this attempt fetches.
    expect(attach).toContain("--pattern SHA256SUMS --pattern '*.tgz' --pattern conformance.json")
    expect(attach).toContain('node scripts/release-sums.mjs --check-present "$stage"')
    // Then the native files join them, and the sums is written over the whole folder and checked by sha256sum.
    expect(attach).toContain('cp "$RUNNER_TEMP/native-files/native.json" "$stage/native.json"')
    expect(attach).toContain(`cp "\${files[@]}" "$stage/"`)
    expect(attach).toContain('node scripts/release-sums.mjs "$stage"')
    expect(attach).toContain('node scripts/release-sums.mjs --check "$stage"')
    expect(attach).toContain('(cd "$stage" && sha256sum -c SHA256SUMS)')
    // --clobber replaces the sums the reusable workflow wrote rather than adding a second asset.
    expect(attach).toContain('--repo "$GITHUB_REPOSITORY" --clobber')
    // The sums goes up first and the files it names follow: a host refuses a file its sums omits, and tolerates a name
    // with no file yet, so the Release is named at every moment of the upload.
    const sumsAt = attach.indexOf('gh release upload "$GITHUB_REF_NAME" "$stage/SHA256SUMS"')
    const filesAt = attach.indexOf(`gh release upload "$GITHUB_REF_NAME" "\${upload[@]}"`)
    expect(sumsAt).toBeGreaterThanOrEqual(0)
    expect(filesAt).toBeGreaterThan(sumsAt)
    expect(attach).toContain('upload=("$stage/native.json")')
  })

  test("the sums helper is the one writer and the one checker of the release's list", () => {
    expect(JSON.parse(read("package.json")).files).toContain("dist")
    expect(read("scripts/release-sums.mjs")).toContain("export function sumsProblems")
    expect(existsSync(join(root, "test/unit/release-sums.test.ts"))).toBe(true)
  })

  test("a verification job reads the finished Release back the way a host reads it", () => {
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const verify = (jobs["verify"]?.steps ?? []).map(step => step.run ?? "").join("\n")
    expect(jobs["verify"]?.needs).toEqual(expect.arrayContaining(["release", "attach"]))
    expect(verify).toContain("gh release download \"$GITHUB_REF_NAME\" --repo \"$GITHUB_REPOSITORY\" --dir")
    expect(verify).toContain("sha256sum -c SHA256SUMS")
    expect(verify).toContain('scripts/release-sums.mjs" --check .')
    expect(verify).toContain('if [ "$PRESENT" = "true" ]; then expected=12; fi')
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
