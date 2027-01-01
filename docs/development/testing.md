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

## The synthetic fixture

`test/conformance/synthetic-fixture.ts` builds the trusted programmatic Utilities fixture through
`createFixture(factory = syntheticProviderFixture)`. An injected matching factory keeps that factory's own trust
identity for a separate conformance run, and a separately loaded public factory is exercised without cross-checkout
imports or fake trust markers. `FIXTURE_REFERENCE` is frozen before any factory runs and holds the plugin identity,
the empty account list, the complete synthetic local state, exact positive inputs for every read and planning method,
the five explicit local mutation expectations and the complete static weather and plan answers. Newer-kit `options`
and `mcpStatus` controls are passed through only when the caller supplies them; authority and execution options are
refused.

Utilities declares no accounts, so the fixture has `accounts: []` and no synthetic alias profiles. Positive and
negative account routing, sibling alias isolation and owned event cursors do not apply; malformed requests that add an
`account` field, a foreign action, a foreign server name or extra arguments are refused. The session cursor in
`utilities_sessions` is owned and supplied by the OpenCode host, and Utilities forwards it opaquely.

`FIXTURE_REFERENCE.expectedEffects` names one exact operation, account, target and before and after state for each
local commit: `timer_set`, `timer_delete`, `speech_synthesize`, `native_install` and `speech_install`. The pinned
plugin-contract v0.8.3 synthetic provider adapter has no local filesystem or child-process transport, and its
string-only fetch response cannot carry verified binary gzip release bytes without corrupting them. The fixture fetch
adapter therefore validates every field, serves only the exact text native release manifest and refuses binary release
assets with `UNAVAILABLE`, changing no state and recording no effect. It never fabricates an install success.

`test/conformance/synthetic-fixture.test.ts` proves the frozen reference, factory identity, separately loaded
factory, opt-in controls, rejected authority options, exact action resources in permission asks, strict fetch
validation and zero state or effect changes on refusal. `test/conformance/utilities-236.test.ts` with
`test/support/utilities-236-host.mjs` packs this repository, byte-checks the packed `dist/index.js` against the
committed bundle, loads that entry through the public registration callback with a persistent SQLite journal and
drives only disposable synthetic programs, synthetic local release files and a synthetic session source. It proves
fresh permission decisions and no dispatch before approval, exact ordered requests including refused and malformed
calls, actual declined and approved commits, plan replay with zero second attempts within and across a restart,
independent timer store, WAV bytes and cache file hashes and modes compared with the fixture reference, timer reads and
snapshot, every weather method and snapshot, two nonempty distinguishable session pages with the explicit time window
preserved, cursor continuation after a restart for an empty result and a newly added row, wrong owner, directory,
project and foreign row refusals, and negative controls that fail on a wrong result, account, permission, cursor,
state, rejection or attempt count.

Local transport limitations remain. Pinned plugin-contract v0.8.3 has no local filesystem or child-process effect
transport and its string-only fetch response cannot carry binary release assets, so the generic conformance checks
`T1.effect-plan`, `T1.effect-approved`, `T1.effect-replay`, `T1.effect-refusal`, `T1.effect-uncertain`,
`T1.rpc-confirmation`, `T1.replay-safe` and `T1.synthetic-fixture` for these local writes still require shared host
support. The direct local proofs above do not claim those generic checks pass. No real session, real timer, system
timer, device, model, install, speech, service call or release qualification is used or claimed.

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
