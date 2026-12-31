// The time and weather programs are downloaded on first use, pinned by manifest/native.json. A checkout with no
// release manifest names no program and says so: NATIVE_FILES_MISSING, not a clash with the contract.
import { afterEach, describe, expect, test } from "vitest"
import { chmodSync, copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { NativeBinaries, detectTarget } from "../../src/provider/backends.js"
import { readNativeManifest } from "../../src/provider/process/install.js"
import { PLATFORMS } from "../../src/domain/contract.js"
import { NATIVE_TAG, SPEECH_RELEASE, VERSION, fixture, releaseServer } from "../fixtures.js"

const repo = fileURLToPath(new URL("../../", import.meta.url))
const cleanups: Array<() => unknown> = []
afterEach(() => { for (const close of cleanups.splice(0).reverse()) void close() })
/** A release answer that has no asset: the manifest fetch must refuse, not reach the network. */
const notFound = async () => new Response(null, { status: 404 })
const TEMP = existsSync("/private/tmp") ? "/private/tmp" : "/tmp"
const target = detectTarget()
// The tests below that read the repository's real native build skip a clean clone without Rust; the fetch tests use a
// synthetic release and always run.
const realBuild = existsSync(join(repo, "manifest", "native.json")) && existsSync(join(repo, "build/native", target, "time-keep"))
if (!realBuild) console.warn(`SKIP the real native-build tests in backends.test.ts: no manifest/native.json or build/native/${target}/time-keep. Run npm run native:ensure with Rust 1.96.0; CI's native job always runs them.`)
// A platform other than this one. A manifest for it names nothing here, whatever platform the runner is on (CI runs linux-x64-gnu).
const other = Object.keys(PLATFORMS).find(platform => platform !== target)
if (other === undefined) throw new Error("PLATFORMS names only this platform")
// The manifest this build wrote (npm run native:ensure), which the checks below read rather than invent.
const built = (): { tag: string; modules: Record<string, Record<string, { executable: { sha256: string } }>> } =>
  JSON.parse(readFileSync(join(repo, "manifest/native.json"), "utf8"))

/** A package root holding one manifest file (or none), and nothing else. Its cache starts empty. */
function packageRoot(manifest: string | undefined, version = VERSION): { root: string; cache: string } {
  const root = realpathSync(mkdtempSync(join(TEMP, "utilities-native-")))
  mkdirSync(join(root, "manifest"), { recursive: true })
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "native-test", version }))
  if (manifest !== undefined) writeFileSync(join(root, "manifest", "native.json"), manifest)
  return { root, cache: join(root, "cache") }
}

/** The build's manifest with this platform's entries moved to another platform: valid, and names nothing here. */
function manifestFor(platform: string): string {
  const release = built()
  const modules = Object.fromEntries(Object.entries(release.modules).map(([module, platforms]) => [module, { [platform]: platforms[target] }]))
  return JSON.stringify({ ...release, modules })
}

describe("the release programs", () => {
  test("a checkout with no manifest says the native files are missing, not that the contract clashed", async () => {
    const { root, cache } = packageRoot(undefined)
    try {
      await expect(new NativeBinaries({ packageRoot: root, cacheRoot: cache, target, fetchImpl: notFound }).platform()).rejects.toMatchObject({ code: "NATIVE_FILES_MISSING" })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a manifest that is not the one this version writes is a contract mismatch", async () => {
    for (const manifest of ["{", JSON.stringify({ schema: 1, modules: { "time-keep": { [target]: { name: "/etc/passwd" } } } })]) {
      const { root, cache } = packageRoot(manifest)
      try {
        await expect(new NativeBinaries({ packageRoot: root, cacheRoot: cache, target }).platform()).rejects.toMatchObject({ code: "CONTRACT_MISMATCH" })
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
  })

  test.skipIf(!realBuild)("a failure is not cached: once the manifest appears, the same instance answers", async () => {
    const { root, cache } = packageRoot(undefined)
    const binaries = new NativeBinaries({ packageRoot: root, cacheRoot: cache, target, fetchImpl: notFound })
    try {
      await expect(binaries.platform()).rejects.toMatchObject({ code: "NATIVE_FILES_MISSING" })
      // The manifest arrives after the plugin loaded, as when the native build finishes after OpenCode started.
      writeFileSync(join(root, "manifest", "native.json"), manifestFor(other))
      await expect(binaries.platform()).rejects.toMatchObject({ code: "UNSUPPORTED_PLATFORM" })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a package with no local manifest reads without fetching, and an accepted install fetches native.json once and caches it by tag", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const f = await fixture(); cleanups.push(f.cleanup)
    const released = readFileSync(join(f.root, "manifest", "native.json"), "utf8")
    server.add([...f.nativeFiles, { name: "native.json", content: Buffer.from(released) }])
    const { root, cache } = packageRoot(undefined)
    try {
      const binaries = new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64" })
      await expect(binaries.platform()).rejects.toMatchObject({ code: "NATIVE_FILES_MISSING" })
      await expect(binaries.cached("time-keep")).rejects.toMatchObject({ code: "NATIVE_FILES_MISSING" })
      expect(server.requests.get("native.json")).toBeUndefined()
      const cached = join(cache, "native", NATIVE_TAG, "native.json")
      expect(existsSync(cached)).toBe(false)
      const installed = await binaries.install("time-keep")
      expect(installed.downloaded).toBe(true)
      expect(server.requests.get("native.json")).toBe(1)
      expect(JSON.parse(readFileSync(cached, "utf8"))).toEqual(JSON.parse(released))
      expect(existsSync(installed.path)).toBe(true)
      expect(installed.sha256).toBe(JSON.parse(released).modules["time-keep"]["darwin-arm64"].executable.sha256)
      // The cache is keyed by the tag and read before any request: the next process answers with no network.
      const offline = new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64", fetchImpl: async () => { throw new TypeError("offline") } })
      await expect(offline.platform()).resolves.toBeUndefined()
      expect(server.requests.get("native.json")).toBe(1)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a cold-cache read overlapping an accepted install cannot suppress the install's fetch", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const f = await fixture(); cleanups.push(f.cleanup)
    const released = readFileSync(join(f.root, "manifest", "native.json"), "utf8")
    server.add([...f.nativeFiles, { name: "native.json", content: Buffer.from(released) }])
    const { root, cache } = packageRoot(undefined)
    try {
      const binaries = new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64" })
      const read = binaries.platform().then(() => undefined, error => error)
      const install = binaries.install("time-keep")
      expect(await read).toMatchObject({ code: "NATIVE_FILES_MISSING" })
      const installed = await install
      expect(installed.downloaded).toBe(true)
      expect(server.requests.get("native.json")).toBe(1)
      await expect(binaries.platform()).resolves.toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a read overlapping an accepted install's pending fetch neither joins nor starts a fetch", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const f = await fixture(); cleanups.push(f.cleanup)
    const released = readFileSync(join(f.root, "manifest", "native.json"), "utf8")
    server.add([...f.nativeFiles, { name: "native.json", content: Buffer.from(released) }])
    const routed = globalThis.fetch
    let releaseFetch = () => {}
    const gate = new Promise<void>(resolve => { releaseFetch = resolve })
    let manifestFetches = 0
    const fetchImpl = async (input: string) => {
      if (input.endsWith("/native.json")) {
        manifestFetches += 1
        await gate
      }
      return routed(input)
    }
    const { root, cache } = packageRoot(undefined)
    try {
      const binaries = new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64", fetchImpl })
      const install = binaries.install("time-keep")
      while (manifestFetches === 0) await new Promise(resolve => setImmediate(resolve))
      expect(manifestFetches).toBe(1)
      const read = binaries.platform().then(() => undefined, error => error)
      let timer: ReturnType<typeof setTimeout> | undefined
      const readResult = await Promise.race([
        read,
        new Promise(resolve => { timer = setTimeout(() => resolve("waited-for-install-fetch"), 1000) }),
      ])
      if (timer !== undefined) clearTimeout(timer)
      expect(readResult).toMatchObject({ code: "NATIVE_FILES_MISSING" })
      expect(manifestFetches).toBe(1)
      expect(server.requests.get("native.json")).toBeUndefined()
      releaseFetch()
      const installed = await install
      expect(installed.downloaded).toBe(true)
      expect(manifestFetches).toBe(1)
      expect(server.requests.get("native.json")).toBe(1)
      await expect(binaries.platform()).resolves.toBeUndefined()
    } finally {
      releaseFetch()
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("a restored cache path must be executable and unsymlinked, and an accepted install repairs or refuses it", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const f = await fixture(); cleanups.push(f.cleanup)
    server.add(f.nativeFiles)
    const binaries = new NativeBinaries({ packageRoot: f.root, cacheRoot: f.cache, target: "darwin-arm64" })
    const target = f.binary("time-keep"), manifest = JSON.parse(readFileSync(join(f.root, "manifest", "native.json"), "utf8")) as { modules: Record<string, Record<string, { executable: { sha256: string } }>> }
    const sha256 = manifest.modules["time-keep"]?.["darwin-arm64"]?.executable.sha256
    chmodSync(target, 0o644)
    await expect(binaries.cached("time-keep")).resolves.toBeUndefined()
    const installed = await binaries.install("time-keep")
    expect(installed.downloaded).toBe(true)
    expect(lstatSync(target).mode & 0o111).not.toBe(0)
    await expect(binaries.cached("time-keep")).resolves.toEqual({ path: target, sha256 })
    const real = join(f.root, "real-time-keep")
    renameSync(target, real)
    symlinkSync(real, target)
    await expect(binaries.cached("time-keep")).rejects.toMatchObject({ code: "UNSAFE_PATH" })
    await expect(binaries.install("time-keep")).rejects.toMatchObject({ code: "UNSAFE_PATH" })
    expect(lstatSync(target).isSymbolicLink()).toBe(true)
  })

  test("an unsupported target or absent manifest entry refuses UNSUPPORTED_PLATFORM without downloading or writing", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const f = await fixture(); cleanups.push(f.cleanup)
    server.add([...f.nativeFiles, { name: "native.json", content: Buffer.from(readFileSync(join(f.root, "manifest", "native.json"), "utf8")) }])
    for (const unsupported of ["win32-x64", "darwin-x64"]) {
      const cache = join(f.root, `cache-${unsupported}`)
      const binaries = new NativeBinaries({ packageRoot: f.root, cacheRoot: cache, target: unsupported })
      await expect(binaries.install("time-keep"), unsupported).rejects.toMatchObject({ code: "UNSUPPORTED_PLATFORM" })
      await expect(binaries.install("weather-signal"), unsupported).rejects.toMatchObject({ code: "UNSUPPORTED_PLATFORM" })
      expect(server.requests.size, unsupported).toBe(0)
      expect(existsSync(cache), unsupported).toBe(false)
    }
  })

  test("fetching native.json uses v<version> for every version including beta prereleases", async () => {
    const f = await fixture(); cleanups.push(f.cleanup)
    const cases: readonly (readonly [string, string])[] = [
      ["0.0.0-beta", "v0.0.0-beta"],
      ["0.0.0-beta.1", "v0.0.0-beta.1"],
      ["0.0.12-beta", "v0.0.12-beta"],
      ["0.0.12", "v0.0.12"],
    ]
    for (const [version, tag] of cases) {
      const { root, cache } = packageRoot(undefined, version)
      const seen: string[] = []
      try {
        const refused = await readNativeManifest(root, {
          cacheRoot: cache,
          fetchImpl: async input => { seen.push(String(input)); return new Response(null, { status: 404 }) },
        }).catch(error => error)
        expect(refused, version).toMatchObject({ code: "NATIVE_MANIFEST_MISSING" })
        expect(seen, version).toEqual([`https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/${tag}/native.json`])
      } finally {
        rmSync(root, { recursive: true, force: true })
      }
    }
    expect(NATIVE_TAG).toBe("v0.0.14")
    const speech = JSON.parse(readFileSync(join(f.root, "manifest", "speech-assets.json"), "utf8")) as { engines: Record<string, { url: string }>; models: Record<string, { url: string }> }
    for (const asset of [...Object.values(speech.engines), ...Object.values(speech.models)]) {
      expect(asset.url).toMatch(/^https:\/\/github\.com\/we-the-rebel-alliance\/utilities-plugin\/releases\/download\/v0\.0\.0\//u)
      expect(asset.url).not.toContain(NATIVE_TAG)
    }
  })

  test("the release server serves speech pins at v0.0.0 and native pins at this release", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const f = await fixture(); cleanups.push(f.cleanup)
    server.use(f.files)
    server.add([...f.nativeFiles, { name: "native.json", content: Buffer.from(readFileSync(join(f.root, "manifest", "native.json"), "utf8")) }])
    expect(server.url).toBe(SPEECH_RELEASE)
    expect(server.nativeUrl).toBe(`https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download/${NATIVE_TAG}`)
    const engine = f.files.get("engine")!.name
    expect((await fetch(`${SPEECH_RELEASE}/${engine}`)).status).toBe(200)
    expect((await fetch(`${server.nativeUrl}/${engine}`)).status).toBe(404)
    expect((await fetch(`${server.nativeUrl}/time-keep-darwin-arm64.gz`)).status).toBe(200)
    expect((await fetch(`${SPEECH_RELEASE}/time-keep-darwin-arm64.gz`)).status).toBe(404)
    expect((await fetch(`${server.nativeUrl}/native.json`)).status).toBe(200)
    expect((await fetch(`${SPEECH_RELEASE}/native.json`)).status).toBe(404)
  })

  test("a package with no local manifest refuses cleanly when an install's native.json is 404, offline or not JSON", async () => {
    const server = await releaseServer(); cleanups.push(server.close)
    const { root, cache } = packageRoot(undefined)
    try {
      const missing = await new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64" }).install("time-keep").catch(error => error)
      expect(missing).toMatchObject({ code: "NATIVE_FILES_MISSING" })
      expect(missing.message).toContain("has no native.json")
      expect(missing.hint).toContain("native_install")
      const offline = await new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64", fetchImpl: async () => { throw new TypeError("offline") } }).install("time-keep").catch(error => error)
      expect(offline).toMatchObject({ code: "NATIVE_FILES_MISSING" })
      expect(offline.hint).toContain("Check the network")
      const invalid = await new NativeBinaries({ packageRoot: root, cacheRoot: cache, target: "darwin-arm64", fetchImpl: async () => new Response("{", { status: 200 }) }).install("time-keep").catch(error => error)
      expect(invalid).toMatchObject({ code: "CONTRACT_MISMATCH" })
      expect(invalid.hint).toContain("manifest is valid")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test.skipIf(!realBuild)("the repository's own build names this platform, and an empty cache has no program to run", async () => {
    const { root, cache } = packageRoot(undefined)
    try {
      const binaries = new NativeBinaries({ packageRoot: repo, cacheRoot: cache, target })
      await expect(binaries.platform()).resolves.toBeUndefined()
      // Nothing is downloaded by looking: an empty cache answers undefined, and the caller asks before any install.
      await expect(binaries.cached("time-keep")).resolves.toBeUndefined()
      await expect(binaries.cached("weather-signal")).resolves.toBeUndefined()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test.skipIf(!realBuild)("a cached program that holds the pinned bytes is used as it is; a link to it is UNSAFE_PATH", async () => {
    const { root, cache } = packageRoot(manifestFor(target))
    try {
      const tag = built().tag, source = join(repo, "build/native", target, "time-keep")
      const cached = join(cache, "native", tag, "time-keep", target, "time-keep")
      mkdirSync(join(cache, "native", tag, "time-keep", target), { recursive: true })
      copyFileSync(source, cached)
      const binaries = new NativeBinaries({ packageRoot: root, cacheRoot: cache, target })
      await expect(binaries.cached("time-keep")).resolves.toEqual({ path: cached, sha256: built().modules["time-keep"]![target]!.executable.sha256 })
      // A link is never followed to a run: it is refused by name, whatever it points at.
      rmSync(cached); symlinkSync(source, cached)
      expect(lstatSync(cached).isSymbolicLink()).toBe(true)
      await expect(binaries.cached("time-keep")).rejects.toMatchObject({ code: "UNSAFE_PATH" })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
