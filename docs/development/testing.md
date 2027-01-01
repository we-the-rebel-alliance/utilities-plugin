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
`createFixture(factory = syntheticProviderFixture)`. The caller's factory is invoked once with the sole spec argument,
and the caller checks trust with its matching public verifier. An independent frozen reference is captured before the
factory runs and holds the plugin identity, the empty account list, the complete synthetic local state, exact
positive inputs for every read and planning method, the five explicit local mutation expectations and the complete
static weather and plan answers. The spec receives separate clones, and both the supplied spec and the returned
fixture are checked against the reference: the spec keys, callbacks and payloads must stay intact, and the returned
fixture must have the exact own data descriptors and a frozen root, no hidden enumerable, non-enumerable or symbol
fields, recursively exact descriptor sets and values including explicitly undefined nested fields, recursively
frozen public contents, no unexpected uncertainty field and no null accounts. Newer-kit `options` and `mcpStatus`
fields are allowed only with their expected values, defaulting to empty objects; authority and execution options are
refused.

`test/conformance/synthetic-fixture.test.ts` loads a disposable clean copy and a disposable instrumented copy of the
exact pinned distribution, the latter with a test-only export of its own `serializeSyntheticFixture`. It proves the
originating module retains the exact `utilitiesAnswerAsk` and `utilitiesFixtureFetch` callback identities, declares
no MCP tools or callbacks and no uncertainty, and exercises those returned callbacks. Substitution of callbacks,
tools, uncertainty or ownership is detected at the caller boundary even when the public fixture fields match and the
original spec stays intact. Checks on public descriptors, payloads and options belong to `createFixture`; checks on
the retained adapters, tool declarations and trust ownership belong to the matching module's instrumented harness,
because the pinned public result omits the adapters.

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

`test/conformance/utilities-236.test.ts` with `test/support/utilities-236-host.mjs` packs this repository,
byte-checks the packed `dist/index.js` against the committed bundle, loads that entry through the public registration
callback with a persistent SQLite journal and drives only disposable synthetic programs, synthetic local release
files, a synthetic session source and a synthetic read-only session database. Under Node the host resolves the bundle's
`bun:sqlite` import to the same read-only interface over `node:sqlite` so the packed `sessions_grep` callback runs.
Every child proves all 37 declared tools and RPC methods register with the exact RPC registration and namespace, and
the suite exercises every declared method callback, including the remaining 14 status, diagnose, sessions search, time
and transcribe callbacks with complete answers. Each trace is one full ordered operation sequence, including trees and
exactly one request, permission, each effect and result per step; permission records are complete and equal, including
every action, resource, session, agent, save, source, verdict, decision and the full metadata input summary; complete
spawn arguments, environment, destination and stdin payload, with exact empty stdin on successful and failed timer
commands and no spawn, fetch or stdin on refusals; complete fetch requests and destinations for both installs. Full
trees of the state, project, whole XDG cache with its sibling files, home, temporary, XDG config, XDG state and whole
XDG data directory including OpenCode database and sibling files are captured after every step, excluding only the
pinned plugin-contract telemetry spool subtree `opencode/plugin-data`. The trees include raw duplicate timer names,
non-WAV project files and sibling state, cache and data directories, stay unchanged on every refusal and replay, and
assert exact workspace keys and exact cache install transitions with every added directory mode and file bytes, hash
and mode. It proves actual declined and approved commits, plan replay with zero second attempts within and across a
restart, independent timer store, WAV bytes and cache file hashes and modes compared with the fixture reference, timer
reads and snapshot, every weather method and snapshot, two nonempty distinguishable session pages with the explicit
time window preserved on both restarts, an out-of-window control, complete filtered and newly added row answers, every
session source call counted in chronology after its request and permission approval, cursor continuation after a
restart for an empty result and a newly added row with explicit resumed requests, wrong owner, directory, project and
foreign row refusals, and negative controls that mutate actual captured proof at the same event count and fail on a
changed permission metadata input, premature spawn or source order, unexpected successful or failed timer stdin,
permission decision or resource, duplicate, empty or wrong owner cursor tokens, lost row id, result, account, state,
rejection, duplicate timer, non-WAV file, state directory or attempt count. It also interrupts each of the five writes
after its applied effect and before confirmation, checks the exact persisted local effects, complete permission record,
approval chronology and command or fetch payloads, restarts, and proves replay refuses with `PLAN_USED` as uncertain
with one recorded dispatch and zero repeated dispatch.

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
