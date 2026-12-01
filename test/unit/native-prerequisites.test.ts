// The release job installs its native tools exactly as CI does. `ci.yml` already carries the fallback for the public
// runner, which grants no passwordless sudo: without it, `cmake` and `libclang` come from pinned PyPI wheels, unpacked
// without pip. `release.yml` had a plain `sudo apt-get` and failed the `v0.0.1` Release at that step, so this test holds
// the two steps equal and runs the release's own script on both kinds of runner.
import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, test } from "vitest"
import { parse as parseYaml } from "yaml"

const root = fileURLToPath(new URL("../../", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")
const CMAKE_WHEEL = "https://files.pythonhosted.org/packages/f4/2e/cefc60143950ca1a8dda26d4c8484e6fc406db16e7ca098ebae549de35f9/cmake-3.31.10-py3-none-manylinux_2_17_x86_64.manylinux2014_x86_64.whl"
const CMAKE_SHA256 = "2f766bb46367e5e0559fa33184653754bce044583a06014dcaebf8e6dff8a1f1"
const CLANG_WHEEL = "https://files.pythonhosted.org/packages/1d/fc/716c1e62e512ef1c160e7984a73a5fc7df45166f2ff3f254e71c58076f7c/libclang-18.1.1-py2.py3-none-manylinux2010_x86_64.whl"
const CLANG_SHA256 = "c533091d8a3bbf7460a00cb6c1a71da93bffe148f172c7d03b1c31fbf8aa2a0b"
const STEP = "Native prerequisites"

type Step = { readonly name?: string; readonly run?: string }

/** The step named `NAME`, found in whichever job holds it. */
function step(path: string, name: string): Step {
  const workflow = parseYaml(read(path)) as { jobs?: Readonly<Record<string, { steps?: readonly Step[] }>> }
  const found = Object.values(workflow.jobs ?? {}).flatMap((job) => job.steps ?? []).filter((candidate) => candidate.name === name)
  expect(found, `${path} has no \`${name}\` step`).toHaveLength(1)
  return found[0]!
}

const cleans: string[] = []
afterEach(() => { for (const directory of cleans.splice(0)) rmSync(directory, { recursive: true, force: true }) })

/** A stub that records its arguments in `$LOG/<name>`; `extra` runs afterwards. */
function stub(bin: string, name: string, extra = ""): void {
  writeFileSync(join(bin, name), `#!/bin/sh\nprintf '%s\\n' "$*" >> "$LOG/${name}"\n${extra}`, { mode: 0o755 })
}

/** A PATH holding only these stubs, and a runner directory with the two files GitHub's script writes to. */
function sandbox(withSudo: boolean) {
  const directory = mkdtempSync(join(tmpdir(), "utilities-prerequisites-"))
  cleans.push(directory)
  const bin = join(directory, "bin"), work = join(directory, "work"), log = join(directory, "log")
  for (const folder of [bin, work, log]) mkdirSync(folder)
  stub(bin, "pkg-config")
  stub(bin, "ls", "exit 1\n")
  stub(bin, "mkdir")
  stub(bin, "curl", 'out=""\nwhile [ $# -gt 0 ]; do\n  if [ "$1" = "-o" ]; then out="$2"; shift 2; else shift; fi\ndone\n[ -n "$out" ] && : > "$out"\n')
  stub(bin, "sha256sum", 'while IFS= read -r line; do printf \'%s\\n\' "$line" >> "$LOG/sha256sum"; done\n')
  stub(bin, "unzip")
  if (withSudo) { stub(bin, "sudo", 'if [ "$1" = "-n" ]; then exit 0; else exec "$@"; fi\n'); stub(bin, "apt-get") }
  return {
    bin, work, log,
    path: join(work, "github-path"),
    environment: join(work, "github-env"),
    env: { PATH: bin, RUNNER_TEMP: work, GITHUB_PATH: join(work, "github-path"), GITHUB_ENV: join(work, "github-env"), LOG: log },
    recorded: (name: string) => readFileSync(join(log, name), "utf8").split("\n").filter((line) => line !== ""),
  }
}

describe("the native prerequisites", () => {
  test("the release installs them with the same step as CI", () => {
    const ci = step(".github/workflows/ci.yml", STEP), release = step(".github/workflows/release.yml", STEP)
    expect(release.name).toBe(ci.name)
    expect(ci.run, "the step runs a script").toBeTruthy()
    expect(release.run).toBe(ci.run)
    expect(release.run).toContain(CMAKE_WHEEL)
    expect(release.run).toContain(CMAKE_SHA256)
    expect(release.run).toContain(CLANG_WHEEL)
    expect(release.run).toContain(CLANG_SHA256)
  })

  /** Run the step's script the way GitHub does: `bash -e` on a script file, with only the sandbox's stubs on PATH. */
  const run = (script: string | undefined, runner: ReturnType<typeof sandbox>) => {
    const file = join(runner.work, "step.sh")
    writeFileSync(file, script ?? "")
    return spawnSync("/bin/bash", ["-e", file], { env: runner.env, encoding: "utf8" })
  }

  test("on a runner with no passwordless sudo, it unpacks the pinned wheels and touches no apt", () => {
    const runner = sandbox(false)
    const result = run(step(".github/workflows/release.yml", STEP).run, runner)
    expect(result.status, result.stderr).toBe(0)
    const fetched = runner.recorded("curl")
    expect(fetched[0]).toContain(CMAKE_WHEEL)
    expect(fetched[0]).toContain(join(runner.work, "cmake-3.31.10.whl"))
    expect(fetched[1]).toContain(CLANG_WHEEL)
    expect(fetched[1]).toContain(join(runner.work, "libclang-18.1.1.whl"))
    const checked = runner.recorded("sha256sum").filter((line) => line !== "-c -")
    expect(checked).toEqual([`${CMAKE_SHA256}  ${join(runner.work, "cmake-3.31.10.whl")}`, `${CLANG_SHA256}  ${join(runner.work, "libclang-18.1.1.whl")}`])
    expect(runner.recorded("unzip")).toEqual([
      `-q -o ${join(runner.work, "cmake-3.31.10.whl")} -d ${join(runner.work, "native-tools/cmake")}`,
      `-q -o ${join(runner.work, "libclang-18.1.1.whl")} -d ${join(runner.work, "native-tools/libclang")}`,
    ])
    expect(readFileSync(runner.path, "utf8")).toBe(`${join(runner.work, "native-tools/cmake/cmake/data/bin")}\n`)
    expect(readFileSync(runner.environment, "utf8")).toBe(`LIBCLANG_PATH=${join(runner.work, "native-tools/libclang/libclang-18.1.1.data/platlib/clang/native")}\n`)
    expect(readdirSync(runner.log).sort()).toEqual(["curl", "ls", "mkdir", "sha256sum", "unzip"])
  })

  test("on a runner that grants sudo, it installs the packages with apt-get", () => {
    const runner = sandbox(true)
    const result = run(step(".github/workflows/release.yml", STEP).run, runner)
    expect(result.status, result.stderr).toBe(0)
    expect(runner.recorded("apt-get")).toEqual(["update", "install -y --no-install-recommends cmake libclang-dev"])
    expect(readdirSync(runner.log).sort()).toEqual(["apt-get", "ls", "sudo"])
  })
})
