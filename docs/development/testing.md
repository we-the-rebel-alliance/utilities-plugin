# Testing

You need Node 24, and Bun 1.4 for the pack test. The full native gate also needs Rust 1.96.0, a C toolchain,
`libclang-dev`, `cmake` and `pkg-config`.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` is the whole gate, in the order CI runs it:

| Stage | What it proves |
|---|---|
| `native:ensure:optional` | The time and weather programs are built for this platform, or the check says `NATIVE_FILES_MISSING` and continues. |
| `lint` | Biome 2.6.9 checks the repository, with the scoped rules in `biome.json`. |
| `typecheck` | `tsc --noEmit` over `src/` and the tests. |
| `check:brand` | `scripts/brand-guard.mjs`: no product brand in the runtime code or paths, and no allowlist entry the tree no longer writes. `test/unit/brand-guard.test.ts` runs the guard's self-test. |
| `bundle` | `dist/index.js` is built from `src/index.ts` with esbuild, one self-contained ESM file. |
| `unit` | Vitest over `test/unit/`: the provider runtime, backends and caches, the options and schemas, the session stopgaps, the speech manifest, the status answer, the glibc floors, the skills, and every export the tree must reach. |
| `pack` | The tarball `npm pack` builds installs with scripts disabled, and its server entry loads. |
| `record:check` | `plugin-kit record --check`: the redacted conformance fixture is current. |
| `kit:check` | `plugin-kit check`: conformance T0 and T1 on OpenCode 2.6.7, the generated docs, the forbidden patterns and no bundled kit. |

CI splits the gate across two jobs. The reusable `plugin` job proves that the committed bundle is current
(`npm run bundle && git diff --exit-code dist/`) and runs the gate without the native toolchain. The `native` job builds
the native programs strictly and then runs `npm run check` again, so the real-program tests run there and nothing skips.

## The suites

| Suite | Proves |
|---|---|
| `test/unit` | each module's schema and refusal, the provider's records and previews, the speech manifest, the timer store, the session SQL and masking, the release asset list, no export the tree does not reach, and the embedded 2.6.7 host's registration, skills and event log. |
| `test/conformance` | The recorded answers replay through the handlers. |
| `test/pack` | The tarball's files and that its `./server` entry loads. |

`test/unit/exports.test.ts` reads every `export` of a function, class, constant or type in `src/` and `scripts/` against
every other file that could import it, so a helper that nothing reaches fails the gate instead of staying as inventory
(AGENTS.md rule 11). A `*.d.mts` stub only types what its `.mjs` already exports, so it never keeps a name alive.

The v2 metadata and contract tests read the installed manifest, the action schemas and the shipped skills together:
every action has a title, description, explicit `effects` and `reversible`; every planning read is effect-free; a
preview and commit pair shares one schema; every skill names only declared methods; no account or provider sign-in is
declared; three private snapshot sources wrap the timer, session and weather reads; and the synthetic time, weather,
speech and session doubles cover positive and negative halves of each route.

The host tests start an embedded OpenCode 2.6.7 in an isolated temporary home and project, so an answer comes from the plugin's
registration alone and nothing is discovered from this repository. `test/unit/telemetry.test.ts` reads the event log
that run appended: every line is in the contract's catalogue, a refused RPC call leaves `plugin.refused`, and no raw
session id or call input is captured. `test/unit/parity-host.test.ts` pins the `v0.0.7`
tool set and checks that every tool that release declared is still present, so a rebuild cannot silently drop one.

## Skips

A checkout without the native toolchain skips the tests that need the real programs, with the reason
`NATIVE_FILES_MISSING`. CI's `native` job installs the prerequisites and runs the strict `npm run native:ensure` first, so
nothing skips there. Do not skip, weaken or delete a test to get green.

## The committed speech manifest

`manifest/speech-assets.json` is written only by `npm run speech:manifest -- --from <folder of the release files>`; no
build or check step writes it. It keeps the `v0.0.0` pins, whose files are published there.

## The contract pin

`package.json` pins the contract to `git+https://github.com/we-the-rebel-alliance/plugin-contract.git#v0.8.3`, and
`package-lock.json` resolves the same tag over `git+https`, so a runner with no SSH key installs it. The tag and its
commit are on [the contract page](../reference/contract.md); move the pin to the contract's next release tag, never a
branch, and never copy a contract module into this repository.

## Contributing

[CONTRIBUTING.md](https://github.com/we-the-rebel-alliance/utilities-plugin/blob/master/CONTRIBUTING.md) has the pull
request rules, the manifest-first order for a new capability and the release steps.
