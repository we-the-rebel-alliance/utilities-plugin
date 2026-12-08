// The two arm64 Linux builds cross-build on boxd-public, inside the same pinned Ubuntu containers as their x64 rows
// (principles decision 0026's exception ends, ci-runners#30's terms). Nothing asks GitHub for an arm64 machine, the
// container's aarch64 cross compiler is installed for those rows, and the closure check names the machine with
// readelf, which reads an ELF of any architecture.
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, test } from "vitest"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")
const WORKFLOW = ".github/workflows/native.yml"

type Row = {
  readonly platform: string
  readonly part?: string
  readonly runner?: string
  /** The pinned image a Linux row builds in, and its options; a macOS row names neither. */
  readonly image?: string
  readonly options?: string
  readonly flags?: string
  readonly artifact?: string
}
type Step = { readonly name?: string; readonly run?: string }
type Job = {
  readonly strategy?: { readonly matrix?: { readonly include?: readonly Row[] } }
  readonly steps?: readonly Step[]
  readonly "runs-on"?: string
  readonly container?: string | { readonly image?: string; readonly options?: string }
}

const workflow = parseYaml(read(WORKFLOW)) as { jobs?: Readonly<Record<string, Job>> }
const rows = workflow.jobs?.["build"]?.strategy?.matrix?.include ?? []
const macosRows = workflow.jobs?.["build-macos"]?.strategy?.matrix?.include ?? []
const buildSteps = workflow.jobs?.["build"]?.steps ?? []
const releaseSteps = workflow.jobs?.["release-files"]?.steps ?? []

const cleans: string[] = []
afterEach(() => { for (const directory of cleans.splice(0)) rmSync(directory, { recursive: true, force: true }) })

/** The row that builds this platform's part. */
function row(platform: string, part: string): Row {
  const found = rows.find((candidate) => candidate.platform === platform && candidate.part === part)
  expect(found, `${WORKFLOW} has no ${platform} ${part} row`).toBeDefined()
  return found!
}

/** A GitHub Actions expression. The `$` is concatenated so no string holds a template placeholder. */
const expression = (body: string) => `$${`{{ ${body} }}`}`

describe("the native workflow's arm64 rows", () => {
  test("the Linux job names our runner directly, and the macOS rows are a job of their own", () => {
    expect(rows.length).toBe(4)
    // A runner is never a matrix variable: the organisation's repository check reads `runs-on` and refuses one.
    expect(workflow.jobs?.["build"]?.["runs-on"]).toBe("boxd-public")
    for (const row of rows) {
      expect(row.platform.startsWith("linux-"), `${row.platform} is not a Linux row`).toBe(true)
      expect(row.runner, `${row.platform} ${row.part} names a runner the job already names`).toBeUndefined()
    }
    expect(macosRows.length).toBe(2)
    for (const row of macosRows) {
      expect(row.runner, `${row.platform} names no runner`).toMatch(/^macos-/u)
      expect(row.image, `${row.platform} would run in a container`).toBeUndefined()
    }
    // The macOS job is the only one whose runner is a matrix value, and both its labels are hosted images.
    expect(workflow.jobs?.["build-macos"]?.["runs-on"]).toBe(expression("matrix.runner"))
    expect(read(WORKFLOW)).not.toMatch(/runner:\s*ubuntu-/u)
  })

  test("cross-builds each arm64 part in the same pinned container as its x64 part", () => {
    const container = workflow.jobs?.["build"]?.container as { image?: string; options?: string } | undefined
    expect(container?.image, "the build job names no image").toBe(expression("matrix.image"))
    for (const part of ["programs", "speech"]) {
      const arm64 = row("linux-arm64-gnu", part), x64 = row("linux-x64-gnu", part)
      expect(arm64.image, `the arm64 ${part} row builds outside a container`).toMatch(/^ubuntu@sha256:[0-9a-f]{64}$/u)
      expect(arm64.image, `the arm64 ${part} row does not use the x64 ${part} image`).toBe(x64.image)
      expect(arm64.options).toBe(x64.options)
      expect(arm64.flags).toContain("--floors")
    }
    expect(read(WORKFLOW)).not.toContain("0026")
  })

  // The runner's egress signs github.com with a certificate of its own, and a fresh image does not trust it, so
  // checkout and every fetch inside the container failed with "CAfile: none". Each Linux row mounts the runner's trust
  // store, and each macOS row runs on the image it asks for, not in a container.
  test("mounts the runner's trust store into every Linux row, and no container for macOS", () => {
    for (const row of rows) {
      expect(row.options, `${row.platform} ${row.part} mounts no trust store`)
        .toContain("/etc/ssl/certs/ca-certificates.crt:/tmp/ci-host-ca.crt:ro")
    }
    for (const row of macosRows) expect(row.image, `${row.platform} would run in a container`).toBeUndefined()
  })

  test("installs the aarch64 cross compiler for the arm64 rows only", () => {
    const step = buildSteps.find((candidate) => candidate.name === "Build prerequisites")
    expect(step?.run, "the build has no Build prerequisites step").toBeTruthy()
    for (const platform of ["linux-arm64-gnu", "linux-x64-gnu"]) {
      const directory = mkdtempSync(join(tmpdir(), "utilities-native-"))
      cleans.push(directory)
      const bin = join(directory, "bin"), work = join(directory, "work"), log = join(directory, "log")
      for (const folder of [bin, work, log]) mkdirSync(folder)
      const stub = (name: string, body: string) => writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$LOG/${name}"\n${body}`, { mode: 0o755 })
      stub("apt-get", "")
      stub("sha256sum", "cat >/dev/null\n")
      stub("curl", 'out=""\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then out="$2"; shift 2; else shift; fi\ndone\nprintf "#!/bin/sh\\nexit 0\\n" > "$out"\n')
      const script = join(work, "step.sh")
      // The step appends the runner's trust store to the image's bundle. The sandbox runs without root, so it names
      // both files, as the step's CI_HOST_CA and CI_CA_BUNDLE hooks allow.
      const bundle = join(work, "ca-certificates.crt"), hostCa = join(work, "host-ca.crt")
      writeFileSync(bundle, "image certificate\n")
      writeFileSync(hostCa, "runner certificate\n")
      // The workflow's own expression, filled in as GitHub would for this row.
      writeFileSync(script, step!.run!.replaceAll(/\$\{\{\s*matrix\.platform\s*\}\}/gu, platform))
      const result = spawnSync("/bin/bash", ["-e", script], {
        env: { PATH: `${bin}:/usr/bin:/bin`, RUNNER_TEMP: work, GITHUB_PATH: join(work, "github-path"), HOME: directory, LOG: log, CI_HOST_CA: hostCa, CI_CA_BUNDLE: bundle },
        encoding: "utf8",
      })
      expect(result.status, result.stderr).toBe(0)
      const installed = readFileSync(join(log, "apt-get"), "utf8")
      const cross = /gcc-aarch64-linux-gnu g\+\+-aarch64-linux-gnu libc6-dev-arm64-cross/u
      expect(cross.test(installed), `${platform} installs the wrong compilers:\n${installed}`).toBe(platform.startsWith("linux-arm64-"))
      // The step appended the runner's certificate to the image's bundle, so a fetch inside the container can verify it.
      expect(readFileSync(bundle, "utf8")).toBe("image certificate\nrunner certificate\n")
    }
  })

  test("the release-files job checks both Linux machines and their floors with readelf", () => {
    const step = releaseSteps.find((candidate) => candidate.name === "Check each Linux binary's architecture and glibc floor")
    expect(step?.run, "the release files do not check the merged binaries").toBeTruthy()
    expect(step!.run).toContain("for platform in linux-x64-gnu linux-arm64-gnu")
    expect(step!.run).toContain("--floors")
    expect(step!.run).not.toContain("--floors-only")
  })
})

/** An ELF64 little-endian header, all readelf needs to name the machine; no program or section headers. */
function elfHeader(machine: number): Buffer {
  const header = Buffer.alloc(64)
  header.set([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0], 0) // magic, ELF64, little endian, version 1, System V
  header.writeUInt16LE(2, 16) // ET_EXEC
  header.writeUInt16LE(machine, 18) // e_machine, 183 AArch64, 62 x86-64
  header.writeUInt32LE(1, 20) // e_version
  header.writeUInt16LE(64, 52) // e_ehsize
  header.writeUInt16LE(56, 54) // e_phentsize
  header.writeUInt16LE(64, 58) // e_shentsize
  return header
}

const readelf = spawnSync("readelf", ["--version"], { stdio: "ignore" }).status === 0

describe.skipIf(!readelf)("the closure check on another machine", () => {
  test("names an AArch64 binary on x86-64 with readelf, where objdump cannot see its machine", () => {
    const directory = mkdtempSync(join(tmpdir(), "utilities-elf-"))
    cleans.push(directory)
    const binary = join(directory, "time-keep")
    writeFileSync(binary, elfHeader(183))
    const result = spawnSync(process.execPath, [join(root, "scripts/native-closure.mjs"), "--floors", "linux-arm64-gnu", binary], { encoding: "utf8" })
    expect(result.status, result.stderr).toBe(0)
    expect(result.stdout.trim()).toBe("time-keep: AArch64, glibc 2.0 or later (floor 2.34), system libraries only")
  })

  test("refuses a binary built for the other machine", () => {
    const directory = mkdtempSync(join(tmpdir(), "utilities-elf-"))
    cleans.push(directory)
    const binary = join(directory, "time-keep")
    writeFileSync(binary, elfHeader(62))
    const result = spawnSync(process.execPath, [join(root, "scripts/native-closure.mjs"), "--floors", "linux-arm64-gnu", binary], { encoding: "utf8" })
    expect(result.status).not.toBe(0)
    expect(result.stderr).toContain("expected a 64-bit little-endian AArch64")
  })
})
