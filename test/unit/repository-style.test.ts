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
    readonly "with"?: Readonly<Record<string, unknown>>
    readonly env?: Readonly<Record<string, string>>
  }[]
}

type Workflow = {
  readonly jobs?: Readonly<Record<string, WorkflowJob>>
  readonly concurrency?: string | { readonly group?: string }
}

/** A GitHub Actions expression. The `$` is concatenated so no string holds a template placeholder. */
const expression = (body: string) => `$${`{{ ${body} }}`}`

const workflow = (path: string) => parseYaml(read(path)) as Workflow

/** The org's release workflow, pinned to the commit this repository reviewed. A CI-class workflow may follow `master`
 * instead, which decision 0058 allows. */
const RELEASE = "we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-release.yml@df619fa03ec7fcd69cf0c415170edc204c6418b9"
const WORKFLOWS = "we-the-rebel-alliance/.github/.github/workflows/"
/** A CI-class workflow: `master`, or a 40-character commit the repository reviewed. */
const ciClass = (name: string) => new RegExp(`^${WORKFLOWS}${name}@(?:master|[a-f0-9]{40})$`, "u")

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
    // A link's target is not prose: the managed header links `#30-second-start`, which is an anchor, not issue 30.
    const text = prose(read("README.md")).replace(/\]\([^)\s]+\)/gu, "]")
    for (const [pattern, what] of HISTORY) expect(text, `the README names ${what}`).not.toMatch(pattern)
  })

  test("the README names the beta tag a consumer pins", () => {
    expect(read("README.md")).toMatch(/github:we-the-rebel-alliance\/utilities-plugin#v\d+\.\d+\.\d+-beta(?:\.\d+)?/u)
  })

  test("the tree names the release it carries: the version, the contract and the host it runs on", () => {
    const pkg = JSON.parse(read("package.json")) as {
      readonly version: string
      readonly devDependencies?: Readonly<Record<string, string>>
      readonly capabilities: { readonly plugin: { readonly host: { readonly opencode: string; readonly tested: readonly string[] } } }
    }
    expect(pkg.version).toBe("0.0.0-beta.1")
    expect(pkg.devDependencies?.["@we-the-rebel-alliance/plugin-contract"]).toBe(
      "git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.0.0-beta.2",
    )
    expect(pkg.devDependencies?.["@opencode/plugin"]).toBe("2.6.7")
    expect(pkg.devDependencies?.["@opencode/sdk"]).toBe("2.6.7")
    expect(pkg.capabilities.plugin.host).toEqual({ opencode: "2.6.7", tested: [] })
    const lock = read("package-lock.json")
    expect(lock).toContain("e6eb2d0715665d27fbe5f921171c5de224d2c3bd")
    expect(lock, "package-lock.json resolves the contract over a git+ssh URL").not.toContain("git+ssh:")
    expect(lock, "package-lock.json holds a stale contract commit").not.toContain("998140ecede77730e394dbde4dbdbc5fdb253557")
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

  test("CI calls the org's reusable plugin CI at master, on OpenCode 2.6.7, on the public runner", () => {
    const plugin = workflow(".github/workflows/ci.yml").jobs?.["plugin"]
    expect(plugin?.uses).toBe("we-the-rebel-alliance/.github/.github/workflows/reusable-plugin-ci.yml@master")
    expect(plugin?.["with"]).toMatchObject({ runner: "boxd-public", install: true, "opencode-version": "2.6.7" })
  })

  test("CI calls the org's repository standards check, and the required check needs it", () => {
    const standards = workflow(".github/workflows/ci.yml").jobs?.["repo-check"]
    expect(standards?.uses).toBe("we-the-rebel-alliance/.github/.github/workflows/reusable-repository-check.yml@master")
    expect(standards?.["with"]).toMatchObject({ runner: "boxd-public", kind: "plugin" })
    expect([workflow(".github/workflows/ci.yml").jobs?.["ci"]?.needs ?? []].flat()).toContain("repo-check")
  })

  test("the required check is named exactly ci, needs every job, and fails closed", () => {
    const jobs = workflow(".github/workflows/ci.yml").jobs ?? {}
    const ci = jobs["ci"]
    expect(ci?.name).toBe("ci")
    expect([ci?.needs ?? []].flat()).toEqual(expect.arrayContaining(["plugin", "native", "brand", "repo-check"]))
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
    expect(pages?.uses).toMatch(ciClass("reusable-docs-publish.yml"))
    expect(pages?.permissions).toEqual({ contents: "read", pages: "write", "id-token": "write" })
    expect(workflow(".github/workflows/docs.yml").jobs?.["pages"]?.["with"]).toMatchObject({ runner: "boxd-public" })
    expect(read(".github/workflows/docs.yml")).toMatch(/workflow_dispatch:/u)
  })

  test("a workflow that runs an action on our runners carries the runner's CA bundle", () => {
    // The runner intercepts TLS and Node trusts only its bundled roots, so setup-node and every Pages action fail with
    // SELF_SIGNED_CERT_IN_CHAIN until NODE_EXTRA_CA_CERTS names the Ubuntu bundle. A caller's `env` never reaches a
    // called workflow, so each workflow that runs an action states it for itself, at workflow level or per job.
    //
    // `docs.yml` runs no action at all: it only calls `reusable-docs-publish.yml`, which carries the bundle for the
    // Pages actions it runs itself. So a `docs.yml` with no `env` is correct, and a `docs.yml` that grows an action
    // without the bundle fails here.
    const missing: string[] = []
    for (const path of [".github/workflows/ci.yml", ".github/workflows/docs.yml", ".github/workflows/native.yml", ".github/workflows/release.yml"]) {
      const document = parseYaml(read(path)) as { env?: Record<string, string>; jobs?: Record<string, WorkflowJob> }
      for (const [name, job] of Object.entries(document.jobs ?? {})) {
        const actions = (job.steps ?? []).map(step => step.uses ?? "").filter(target => target !== "" && !target.startsWith("./") && !target.endsWith(".yml"))
        if (actions.length === 0) continue
        const held = document.env?.["NODE_EXTRA_CA_CERTS"] ?? job.env?.["NODE_EXTRA_CA_CERTS"]
        if (held !== "/etc/ssl/certs/ca-certificates.crt") missing.push(`${path}: ${name} runs ${actions[0]}`)
      }
    }
    expect(missing).toEqual([])
    // The claim is symmetric: the Pages workflow runs no action, and the workflow it calls carries the bundle.
    const pages = workflow(".github/workflows/docs.yml").jobs?.["pages"]
    expect(pages?.steps ?? [], "docs.yml runs a step of its own").toEqual([])
    expect(pages?.uses).toMatch(ciClass("reusable-docs-publish.yml"))
  })

  test("every job runs on our runner, named directly, apart from the two hosted macOS jobs", () => {
    // Decision 0025: a workflow names its scale set, never a variable that could fall back to GitHub's Linux runners.
    // A macOS job names its hosted image the same way, one label per job.
    const found: string[] = []
    for (const path of [".github/workflows/ci.yml", ".github/workflows/docs.yml", ".github/workflows/native.yml", ".github/workflows/release.yml"]) {
      for (const [name, job] of Object.entries(workflow(path).jobs ?? {})) {
        if (job.uses) continue
        const runner = job["runs-on"] ?? ""
        const ours = ["boxd", "boxd-public", "boxd-windows", "boxd-deploy"].includes(runner)
        const hosted = /^macos-/u.test(runner)
        if (!ours && !hosted) found.push(`${path}: ${name} runs on ${JSON.stringify(runner)}`)
      }
    }
    expect(found).toEqual([])
    // No job anywhere names its runner through a variable.
    for (const path of [".github/workflows/ci.yml", ".github/workflows/docs.yml", ".github/workflows/native.yml", ".github/workflows/release.yml"]) {
      expect(read(path), `${path} names a runner through a variable`).not.toContain("runs-on: $")
    }
  })

  test("no workflow that calls a reusable one repeats the concurrency group the callee holds", () => {
    // `reusable-docs-publish.yml` declares `concurrency: group: pages`, and the Pages call deadlocks when its caller
    // declares the same group: GitHub cancels the run at once. A calling workflow leaves concurrency to the callee.
    const pages = workflow(".github/workflows/docs.yml")
    expect(pages.jobs?.["pages"]?.uses).toMatch(ciClass("reusable-docs-publish.yml"))
    expect(pages.concurrency, "docs.yml repeats the reusable workflow's `pages` concurrency group").toBeUndefined()
  })

  test("release.yml triggers on v* tags", () => {
    const release = read(".github/workflows/release.yml")
    expect(release).toMatch(/on:\s*\n\s*push:\s*\n\s*tags:\s*\n\s*-\s*"v\*"/u)
    expect(release).not.toContain("beta-v*")
    expect(release).not.toContain("beta-v${{")
  })

  test("the Release calls the reusable release workflow, which writes bare-name SHA256SUMS", () => {
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const release = jobs["release"]
    expect(release?.uses).toBe(RELEASE)
    expect(release?.permissions).toMatchObject({ contents: "write" })
    expect(release?.["with"]).toMatchObject({
      runner: "boxd-public",
      // The native files the `native` job staged join `release/` before the sums is written.
      "extra-artifact": expression("needs.native.outputs.present == 'true' && 'native-files' || ''"),
    })
    // The reusable workflow creates the Release. No other job runs a release command of its own, and nothing uploads an
    // asset after the Release exists.
    const verify = jobs["verify"]
    expect(verify?.needs).toEqual(expect.arrayContaining(["release"]))
    expect((verify?.steps ?? []).map(step => step.run ?? "").join("\n")).toContain("sha256sum -c SHA256SUMS")
    for (const [name, job] of Object.entries(jobs)) {
      const runs = (job.steps ?? []).map(step => step.run ?? "").join("\n")
      expect(runs, `${name} creates the Release itself`).not.toMatch(/gh release create|npm publish/u)
    }
  })

  test("the Release creates its assets once: no attach job, no --clobber, no asset upload after it", () => {
    // A published asset is never replaced (how-we-work/repository-style.md). The `extra-artifact` input is why there is
    // no second upload at all: the native files are part of the one sums and the one `gh release create`.
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    expect(jobs["attach"], "release.yml still has an `attach` job").toBeUndefined()
    for (const [name, job] of Object.entries(jobs)) {
      const runs = (job.steps ?? []).map(step => step.run ?? "").join("\n")
      expect(runs, `${name} rewrites a published asset`).not.toMatch(/--clobber/u)
      expect(runs, `${name} uploads an asset after the Release exists`).not.toMatch(/gh release upload/u)
    }
    expect(read(".github/workflows/release.yml")).not.toMatch(/--clobber/u)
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

  test("native staging passes exactly the manifest's files to the release, never a directory", () => {
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const stage = (jobs["native"]?.steps ?? []).find(step => step.run?.includes("attach-native.mjs"))
    expect(stage?.env?.["GH_TOKEN"]).toBeDefined()
    expect(stage?.run).toContain('--out "$RUNNER_TEMP/native-files/native"')
    expect(stage?.run).toContain('cp manifest/native.json "$RUNNER_TEMP/native-files/native.json"')
    expect(stage?.run).toContain('scripts/release-assets.mjs "$RUNNER_TEMP/native-files/native"')
    expect(stage?.run).not.toContain("native-files/*")
    const upload = (jobs["native"]?.steps ?? []).find(step => step.uses?.includes("actions/upload-artifact"))
    expect(upload?.["with"]).toMatchObject({ name: "native-files", path: `${expression("runner.temp")}/native-files` })
  })

  test("the native-files artifact holds only native.json and the staged programs", () => {
    // Every regular file under the artifact becomes a Release asset, because the reusable release copies each one into
    // `release/` before the sums is written. A stray file here is a thirteenth asset and a failed `verify`.
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const stage = (jobs["native"]?.steps ?? []).find(step => step.run?.includes("attach-native.mjs"))
    const script = stage?.run ?? ""
    // Nothing is written inside the artifact folder but the two things the Release carries.
    for (const line of script.split("\n").filter(line => line.includes(">"))) {
      expect(line, `the staging step writes inside native-files: ${line}`).not.toMatch(/>\s*"?\$RUNNER_TEMP\/native-files/u)
    }
    // Anything else under the folder stops the job before the artifact is uploaded.
    expect(script).toContain('find "$RUNNER_TEMP/native-files" -type f ! -path "$RUNNER_TEMP/native-files/native.json"')
  })

  test("the sums helper is the one checker of the release's list", () => {
    expect(JSON.parse(read("package.json")).files).toContain("dist")
    expect(read("scripts/release-sums.mjs")).toContain("export function sumsProblems")
    expect(existsSync(join(root, "test/unit/release-sums.test.ts"))).toBe(true)
  })

  test("a verification job reads the finished Release back the way a host reads it", () => {
    const jobs = workflow(".github/workflows/release.yml").jobs ?? {}
    const verify = (jobs["verify"]?.steps ?? []).map(step => step.run ?? "").join("\n")
    expect(jobs["verify"]?.needs).toEqual(expect.arrayContaining(["release", "native"]))
    expect(verify).toContain("gh release download \"$GITHUB_REF_NAME\" --repo \"$GITHUB_REPOSITORY\" --dir")
    expect(verify).toContain("sha256sum -c SHA256SUMS")
    expect(verify).toContain('scripts/release-sums.mjs" --check .')
    expect(verify).toContain('if [ "$PRESENT" = "true" ]; then expected=12; fi')
  })

  test("a CI-class reusable workflow follows master or a reviewed commit, and a release workflow pins one", () => {
    for (const path of [".github/workflows/ci.yml", ".github/workflows/docs.yml", ".github/workflows/release.yml"]) {
      for (const [name, job] of Object.entries(workflow(path).jobs ?? {})) {
        if (!job.uses) continue
        const uses = job.uses
        if (uses === RELEASE) continue
        expect(uses, `${path}: ${name}: ${uses}`).toMatch(/^we-the-rebel-alliance\/\.github\/\.github\/workflows\/reusable-[a-z-]+\.yml@(?:master|[a-f0-9]{40})$/u)
        expect(uses, `${path}: ${name} calls a release workflow without a commit pin`).not.toMatch(/reusable-[a-z-]*release[a-z-]*\.yml@master$/u)
      }
    }
  })
})
