import { createHash } from "node:crypto"
import { execFileSync, spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { afterEach, describe, expect, test } from "vitest"

// manifest/speech-assets.json is committed and pinned here: the three speech engines and the four models, at this
// release's URLs and with the same bytes as the last release. A change to a pin is a deliberate edit to this test as
// well, made with `npm run speech:manifest -- --from <folder of the release files>`.
const root = fileURLToPath(new URL("../..", import.meta.url))
const read = (path: string) => readFileSync(join(root, path), "utf8")
const RELEASE = "https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/v0.0.0/"
const file = (name: string, bytes: number, sha256: string) => ({ name, url: `${RELEASE}${name}`, sha256, bytes })

const PINNED = {
  engines: {
    "darwin-arm64": file("utilities-speech-darwin-arm64", 45544912, "1cef11dbba30ac744609cfc5076dc078fa1653c8e2b1807739d7ce5924248665"),
    "linux-x64-gnu": file("utilities-speech-linux-x64-gnu", 50826920, "21c6812369dd7c52c083624acd4a5b88ecbcdc15c31d33b0273a71b575024430"),
    "linux-arm64-gnu": file("utilities-speech-linux-arm64-gnu", 50282600, "d9d1ddd200a8fc3335803b87641de6da22c28ac143cfc231ef9bc2101db325f7"),
  },
  models: {
    "tiny-q5_1": file("ggml-tiny-q5_1.bin", 32152673, "818710568da3ca15689e31a743197b520007872ff9576237bda97bd1b469c3d7"),
    "kitten-model": file("kitten_tts_nano_v0_8.onnx", 24369971, "f7b0afcbee92870b32b8e0276d855b954dc25470c9f051b376ac7eee537c76fc"),
    "kitten-voices": file("kitten_tts_nano_v0_8-voices.npz", 3278902, "8aa7cee235abb0739cb51e6559685f65a4dacd95568833d05699b1633f519b3f"),
    "kitten-config": file("kitten_tts_nano_v0_8-config.json", 688, "b66006ccbeccd4de5fc3c9272059c47f5725df7215fd889785c03602652fab64"),
  },
}

describe("the committed speech manifest", () => {
  test("pins exactly the seven release files, at the v0.0.0 URLs, with their sizes and SHA-256s", () => {
    expect(JSON.parse(read("manifest/speech-assets.json"))).toEqual(PINNED)
  })

  test("names no earlier release", () => {
    expect(read("manifest/speech-assets.json")).not.toContain("v0.0.7")
  })

  test("is tracked: the .gitignore no longer ignores it", () => {
    expect(read(".gitignore").split("\n")).not.toContain("manifest/speech-assets.json")
  })

  test("no build, pack or release step writes it: only the maintainer command names it as a file to write", () => {
    const steps = ["scripts/native-files.mjs", "scripts/native-ensure.mjs", "scripts/native-build.sh", "scripts/build.mjs", "scripts/native-notices.mjs"]
    for (const path of steps) expect({ path, names: /["'`]manifest\/speech-assets\.json["'`]/.test(read(path)) }).toEqual({ path, names: false })
  })

  test("the maintainer command is the one writer, and it is documented", () => {
    expect(JSON.parse(read("package.json")).scripts["speech:manifest"]).toBe("node scripts/speech-manifest.mjs")
    expect(read("CONTRIBUTING.md")).toContain("npm run speech:manifest")
  })
})

const scratch: string[] = []
afterEach(() => { for (const root of scratch.splice(0)) rmSync(root, { recursive: true, force: true }) })
const MODEL_NAMES: Readonly<Record<string, string>> = {
  "tiny-q5_1": "ggml-tiny-q5_1.bin",
  "kitten-model": "kitten_tts_nano_v0_8.onnx",
  "kitten-voices": "kitten_tts_nano_v0_8-voices.npz",
  "kitten-config": "kitten_tts_nano_v0_8-config.json",
}
const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex")

/** A synthetic throwaway copy of the speech manifest script and its inputs, with no real files or network. */
function speechWorkspace(version: string, existingTag: string | undefined) {
  const root = mkdtempSync(join(tmpdir(), "utilities-speech-manifest-"))
  scratch.push(root)
  mkdirSync(join(root, "scripts"), { recursive: true })
  mkdirSync(join(root, "native"), { recursive: true })
  mkdirSync(join(root, "src/domain"), { recursive: true })
  mkdirSync(join(root, "manifest"), { recursive: true })
  const from = join(root, "files")
  mkdirSync(from, { recursive: true })
  writeFileSync(join(root, "scripts/speech-manifest.mjs"), read("scripts/speech-manifest.mjs"))
  writeFileSync(join(root, "src/domain/contract.ts"), read("src/domain/contract.ts"))
  writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module", version }))
  const assets = Object.entries(MODEL_NAMES).map(([role, name]) => {
    const content = Buffer.from(`synthetic:${role}`)
    writeFileSync(join(from, name), content)
    return { role, name, bytes: content.length, sha256: hash(content) }
  })
  writeFileSync(join(root, "native/model-sources.json"), JSON.stringify({ assets }))
  const engine = Buffer.from("synthetic:engine")
  writeFileSync(join(from, "utilities-speech-darwin-arm64"), engine)
  if (existingTag !== undefined) {
    const url = `https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/${existingTag}/${MODEL_NAMES["tiny-q5_1"]}`
    writeFileSync(join(root, "manifest/speech-assets.json"), JSON.stringify({ engines: {}, models: { "tiny-q5_1": { name: MODEL_NAMES["tiny-q5_1"], url, bytes: 1, sha256: "0".repeat(64) } } }))
  }
  return { root, from, run: (extra: readonly string[] = []) => spawnSync(process.execPath, ["scripts/speech-manifest.mjs", "--from", from, ...extra], { cwd: root, encoding: "utf8" }) }
}

describe("legacy and staged speech pins", () => {
  test("a beta tree keeps the committed legacy v0.0.0 pins by default and writes staged beta pins only with --tag", () => {
    const work = speechWorkspace("0.0.0-beta.1", "v0.0.0")
    const legacy = work.run()
    expect(legacy.status, legacy.stderr).toBe(0)
    const legacyManifest = JSON.parse(readFileSync(join(work.root, "manifest/speech-assets.json"), "utf8")) as { engines: Record<string, { name: string; url: string; sha256: string; bytes: number }>; models: Record<string, { name: string; url: string; sha256: string; bytes: number }> }
    expect(legacyManifest.engines["darwin-arm64"]).toMatchObject({
      name: "utilities-speech-darwin-arm64",
      url: "https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/v0.0.0/utilities-speech-darwin-arm64",
      bytes: Buffer.byteLength("synthetic:engine"),
      sha256: hash(Buffer.from("synthetic:engine")),
    })
    for (const [role, name] of Object.entries(MODEL_NAMES)) {
      expect(legacyManifest.models[role], role).toMatchObject({
        name,
        url: `https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/v0.0.0/${name}`,
        bytes: Buffer.byteLength(`synthetic:${role}`),
        sha256: hash(Buffer.from(`synthetic:${role}`)),
      })
    }
    const staged = work.run(["--tag", "beta-v0.0.0"])
    expect(staged.status, staged.stderr).toBe(0)
    const stagedManifest = JSON.parse(readFileSync(join(work.root, "manifest/speech-assets.json"), "utf8")) as { engines: Record<string, { url: string }>; models: Record<string, { url: string }> }
    for (const asset of [...Object.values(stagedManifest.engines), ...Object.values(stagedManifest.models)]) {
      expect(asset.url).toMatch(/^https:\/\/github\.com\/we-the-rebel-alliance\/utilities-plugin\/releases\/download\/beta-v0\.0\.0\//u)
      expect(asset.url).not.toContain("/download/v0.0.0/")
    }
  })

  test("malformed or mismatched tags are refused without rewriting the manifest, and legacy versions derive v<version>", () => {
    const work = speechWorkspace("0.0.0-beta", "v0.0.0")
    const before = readFileSync(join(work.root, "manifest/speech-assets.json"), "utf8")
    for (const tag of ["beta-v0.0.00", "beta-v0.0.1", "v0.0.0-beta", "beta-v0.0.1-beta"]) {
      const refused = work.run(["--tag", tag])
      expect(refused.status, tag).not.toBe(0)
      expect(readFileSync(join(work.root, "manifest/speech-assets.json"), "utf8"), tag).toBe(before)
    }
    const legacy = speechWorkspace("0.0.12", undefined)
    const run = legacy.run()
    expect(run.status, run.stderr).toBe(0)
    const manifest = JSON.parse(readFileSync(join(legacy.root, "manifest/speech-assets.json"), "utf8")) as { models: Record<string, { url: string }> }
    expect(manifest.models["tiny-q5_1"]!.url).toContain("/releases/download/v0.0.12/")
    for (const beta of ["0.0.0-beta", "0.0.0-beta.1"]) expect(speechWorkspace(beta, undefined).run().status, beta).not.toBe(0)
    const odd = speechWorkspace("0.0.0-beta.01", "v0.0.0").run()
    expect(odd.status).not.toBe(0)
    expect(odd.stderr).toContain("is not of the form")
  })
})

describe("the native manifest tag", () => {
  test("native-files writes v<version> for every version including 0.0.0-beta and 0.0.0-beta.1", () => {
    const make = (version: string) => {
      const root = mkdtempSync(join(tmpdir(), "utilities-native-files-"))
      scratch.push(root)
      mkdirSync(join(root, "scripts"), { recursive: true })
      mkdirSync(join(root, "native"), { recursive: true })
      mkdirSync(join(root, "src/domain"), { recursive: true })
      writeFileSync(join(root, "scripts/native-files.mjs"), read("scripts/native-files.mjs"))
      writeFileSync(join(root, "src/domain/contract.ts"), read("src/domain/contract.ts"))
      writeFileSync(join(root, "package.json"), JSON.stringify({ type: "module", version }))
      writeFileSync(join(root, "native/sources.json"), JSON.stringify({ rust: "1.96.0", binaries: {} }))
      writeFileSync(join(root, "native/model-sources.json"), JSON.stringify({ assets: [] }))
      return root
    }
    for (const [version, tag] of [["0.0.0-beta", "v0.0.0-beta"], ["0.0.0-beta.1", "v0.0.0-beta.1"], ["0.0.12", "v0.0.12"]] as const) {
      const root = make(version)
      execFileSync(process.execPath, ["scripts/native-files.mjs"], { cwd: root, encoding: "utf8" })
      expect(JSON.parse(readFileSync(join(root, "manifest/native.json"), "utf8")).tag, version).toBe(tag)
    }
  })
})
