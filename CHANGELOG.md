# Changelog

## [0.0.14] - 2026-12-30

- **README:** places `## Capabilities` and `## Errors` between `## Documentation` and `## Development`, so the README
  carries the canonical ten sections in order, and updates every release pin and example to `v0.0.14`.
- **Skills:** completes coverage of the three declared sources (`utilities.timers`, `utilities.sessions`,
  `utilities.weather`) and five actions (`utilities.timer.set`, `utilities.timer.delete`,
  `utilities.speech.synthesize`, `utilities.native.install`, `utilities.speech.install`) with the `v0.8.3`
  allow-by-default permission wording: `access: all` runs every non-denied method, `ask-changes` asks before every
  mutating method, and `read-only` denies them, while user rules and a method's `effect: deny` always apply. Adds a
  regression test for source and action coverage and for stale beta or forced-ask wording.
- **Release:** moves the package to `0.0.14` and tag `v0.0.14`; `release.yml` keeps its reviewed pin and permissions.
- **Docs:** corrects the action effects notes so `utilities.timer.delete` is named as `irreversible` rather than
  `local`.

## [0.0.13] - 2026-12-30

- **Contract:** moves to `plugin-contract` v0.8.3, commit `cccf84a31421717b335bde9f7d06bf86e5a863ec`, and the pin keeps
  the plain tag `#v0.8.3` over `git+https`.
- **Release:** moves the package to the plain `0.0.13` version and tag `v0.0.13`. `release.yml` already grants
  `contents: write` and `actions: read` beside the reviewed reusable-release pin.
- **Allow-by-default permissions:** under `options.access: "all"` every non-denied method runs without a forced prompt;
  `ask-changes` asks before every mutating method and `read-only` denies them. The now-inert `effect: "ask"`
  declarations are removed, and a method's `effect: "deny"` and the person's OpenCode rules always apply.
- **Sources:** declares three private, free snapshot sources over existing handlers: `utilities.timers` (a table from
  `timers_snapshot`), `utilities.sessions` (a table from `sessions_snapshot`) and `utilities.weather` (a record from
  `weather_snapshot`, with a location param bound to the source scope key `location`). The manifest now declares 37
  methods, and the timer actions name `utilities.timers` in `appliesTo`.
- **Docs and fixtures:** refreshes the generated capability, configuration and error tables, the recorded conformance
  snapshots, the access wording in docs and skills, and the plain release pins in README and docs.

## 0.0.0-beta.3 (2026-12-28)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.6, commit `c8fbd1b6d9af4bdb8459ef82f6979051c16aed23`.

## 0.0.0-beta.2 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.3, commit `adf52f959f68bab604d8a28c457f7d60a1517986`.
- **Timer deletion effect:** `utilities.timer.delete` declares `effects: ["irreversible"]` instead of `["local"]`
  because a deleted timer cannot be restored. Confirmation behaviour is unchanged (`ask` under `all` and `ask-changes`,
  refused under `read-only`).
- **Release workflow:** pins `reusable-plugin-release.yml` at `676c58ee37ae4d3661ffca68150f37bfe84adabc`.
- **Tests:** adds handler-and-permission coverage for declined installs, declined timer deletion, non-alerting timers and
  file-only speech synthesis.

## 0.0.0-beta.1 (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.2, commit `e6eb2d0715665d27fbe5f921171c5de224d2c3bd`.
- **Storage of previews:** the content of a preview is deleted from the local file when its commit ends, or at the next
  preview or start after its 15 minutes if nobody commits it. The answer of a successful commit stays for at least seven
  days, so a repeated commit gets the same answer and nothing runs twice.

## 0.0.0-beta (2026-12-27)

- **Contract:** moves to `plugin-contract` v0.0.0-beta.1, commit `db6f0b6c3d407022e0ec8527df9063589a33fc10`.
- The beta host baseline moves from exact OpenCode `2.6.6` to exact OpenCode `2.6.7`, with all `@opencode/*`
  development pins at `2.6.7` and `tested` left empty.
- Tool descriptions are one line of at most 300 characters, the namespace summary meets the contract's 300 character
  limit, and the five skills name exact tool spellings and routing boundaries. Unused query helpers, the unused speech
  cache accessor, the unreachable installer command and a synthetic-key fixture branch are removed, and the six weather
  handlers share one wrapper.
- Move the `plugin-contract` pin from `v0.10.0` (commit `2b82d278d07186852382fba26b51f974f3529466`) to the pretag
  `v0.0.0-beta` (commit `78e3b630da527a181959529001963477ddd046ba`), over `git+https` in `package.json` and
  `package-lock.json`.
- Widen the contract-pin checks and the repository style check so that a prerelease tag is accepted.
- `NOTICE`, `README.md` and the contract and testing pages name the new version and commit.

## 0.0.12 (2026-12-20)

- Pin `plugin-contract` `v0.10.0`, commit `2b82d278d07186852382fba26b51f974f3529466`.
- Check the connection metadata and exported artwork in the packed plugin.

## 0.0.11 (2026-12-19)

- **OpenCode 2.6.4 and contract pin (`v0.9.0`):** upgrades `@opencode/plugin` and `@opencode/sdk` to `2.6.4`, sets `host.opencode` to `>=2.5.1 <2.7.0` (`tested: ["2.6.4", "2.5.1"]`), and pins `@we-the-rebel-alliance/plugin-contract` (`plugin-contract` v0.9.0) at commit `d4a0d0db5b48e06d883555ab9fb39ba94e6c692a` over `git+https://`.

## 0.0.10 (2026-12-14)

Moves the plugin to OpenCode 2.5.1 and plugin-contract v0.6.0, and adopts the organisation's repository standards check.
No method, option or behaviour changes, the Release is created once, and none of its assets is ever replaced.

- **OpenCode 2.5.1.** `@opencode/plugin` and `@opencode/sdk` move from 2.4.5 to 2.5.1, and `capabilities.plugin.host`
  becomes `>=2.4.5 <2.6.0` with `tested: ["2.5.1"]`. The host tests, the pack test and the conformance fixture run on
  2.5.1. The plugin still registers its skills through `ctx.skill.transform`, because 2.5.1 does not scan an installed
  plugin package's `skills/` folder either.
- **`plugin-contract` 0.6.0.** The pin moves from the tag `v0.5.0` to the tag `v0.6.0`, which names the commit
  `b3af392c48abf670a85706b13230af0db119d63e`, and `NOTICE` names the new version. `register(...)` receives
  `{ telemetry: { version } }`. `package-lock.json` resolves the contract over `git+https`, with no `git+ssh` URL.
- **The session schema is recorded again.** `test/fixtures/opencode-2.5.1-schema.sql` replaces the 2.4.5 recording,
  captured read-only from a real 2.5.1 database. The four tables and their eight indexes are byte for byte the same, so
  no SQL or column list changes.
- **The organisation's reusable workflows.** `ci.yml` calls `reusable-plugin-ci.yml` at `master` with
  `opencode-version: "2.5.1"`, and adds the `repo-check` job, which calls `reusable-repository-check.yml` at `master`
  with `kind: plugin`; the required `ci` check needs it too. `release.yml` pins
  `df619fa03ec7fcd69cf0c415170edc204c6418b9`.
- **Decision 0058's house style.** `LICENSE` names `we-the-rebel-alliance` as the copyright holder, `AGENTS.md` carries
  the organisation baseline inside its 120-line budget with no stale release literal, and the README carries the
  managed header. The install pins are `#v0.0.10`.
- `release.yml` waits for the `native.yml` run on the tagged commit to finish and fails the release unless it
  succeeded. It used to ask only for a run that had already succeeded, and published a Release with no `native.json`
  and no programs when the run was still going (v0.0.9) or had failed (v0.0.8). A host then refuses such a Release
  with `NATIVE_FILES_MISSING` and has no step that can install around it. The `native` job's timeout is 45 minutes,
  so the 40-minute wait and the staging fit.
- `native.yml` names its runner directly in every job: the Linux job says `boxd-public` instead of passing it through the
  matrix, and the two macOS builds are two jobs of their own, `macos-26` and `macos-15-intel`, because a matrix value is
  never one of our runners and a hosted label is a runner. The workflow states `NODE_EXTRA_CA_CERTS` once at workflow
  level, and its `container` is two strings rather than a template over an object.
- darwin-x64 stages the programs and takes a speech engine only if the build produced one: ONNX Runtime ships no
  prebuilt static library for x86_64-apple-darwin, so the unconditional copy failed the job under `set -euo pipefail`.
- `docs.yml` states why it sets no `NODE_EXTRA_CA_CERTS`: it runs no action of its own, and the Pages actions run inside
  `reusable-docs-publish.yml`, which carries the runner's CA bundle for its own jobs. A caller's `env` never reaches a
  called workflow, so an `env` here would be a no-op.
- `@opencode/client` is no longer a dev dependency: no file imports it, and `@opencode/plugin` and `@opencode/sdk`
  resolve it themselves. The lockfile is otherwise unchanged.
- The dead code is gone: `NAME`, `FAILURES`, `cachedNative`, `weatherHosts`, `DEFAULT_VOICE`, the `WeatherKey` alias and
  the rest reached nothing, and the helpers only their own file used are no longer exported. `test/unit/exports.test.ts`
  reads real imports rather than mentions, and fails on the next one. `grep`'s unused `_now` went with them.
- The docs say what the tree is: the runner policy, why the Pages workflow sets no CA bundle, the two macOS builds as
  their own jobs, the speech files' size on each platform, and the organisation's security policy instead of a
  repository file that is not there.
- `release.yml` passes the staged native files to the reusable release workflow as `extra-artifact`, which joins them to
  `release/` before `SHA256SUMS` is written. The `attach` job is gone, so nothing uploads an asset after the Release
  exists and no `--clobber` appears.
- The reusable release workflow is pinned at `df619fa03ec7fcd69cf0c415170edc204c6418b9`, the reviewed commit that
  accepts `extra-artifact`.
- `scripts/release-sums.mjs` is the checker only: `sumsProblems` holds a finished Release to the rule a host applies,
  and `sumsText` and the `--check-present` weaker check went with the second write they served.
- `verify` keeps reading the Release back: every asset is downloaded, `sha256sum -c SHA256SUMS` passes over all twelve
  or three, and each file but the sums and its signature is named in it.

## 0.0.9 (2026-12-08)

The OpenCode 2.4.5 baseline: the host API, the contract and the reusable workflows move up together, and no method,
option or behaviour changes.

- Host: tested on OpenCode 2.4.5, inside the unchanged `>=2.4.1 <2.5.0` range. The dev dependencies
  `@opencode/client`, `@opencode/plugin` and `@opencode/sdk` pin 2.4.5, and the host tests boot that release.
- The session schema the stopgap reads is recorded again, read-only, from a real OpenCode 2.4.5 database:
  `test/fixtures/opencode-2.4.5-schema.sql` replaces the 2.4.1 recording. The tables and columns are the same; only
  the indexes differ, and the session tests build every synthetic database from the new file.
- Contract: pinned to `plugin-contract` v0.4.3, commit `a1c2ddc6f4337d061285081cb70a884ce8891f90`, over
  `git+https://`. `dist/index.js`, `NOTICE`, `fixtures/conformance.json` and the generated docs are rebuilt against
  it; the manifest stays as it was apart from `host.tested`.
- CI: the reusable `ci`, `docs` and `release` workflows of `we-the-rebel-alliance/.github` are pinned at commit
  `9845d9676dc7424f09171cec82ebefa97e77b88a`, which installs 2.4.5 in the smoke test and hands the runner's CA bundle
  to Node. `ci.yml` and `release.yml` set `NODE_EXTRA_CA_CERTS` for their own jobs, and so does the `release files`
  job of `native.yml`, whose attestation failed with a certificate chain error.
- CI: the `native` job uses the runner's own Bun when it is 1.4.5 or newer, and installs `bun-v1.4.5` from bun.sh
  otherwise. The setup action is gone: it downloads through the Actions Node client, which refuses the runner's proxy
  certificate.
- The install line pins `v0.0.9`.

## 0.0.8 (2026-12-07)

No method, option or behaviour changes. A Release now installs on a host.

- `SHA256SUMS` names every asset the Release carries. The reusable release workflow writes it over the packed tarball
  and `conformance.json` only, and the `attach` job then added `native.json` and the eight native programs without
  touching it, so a host that keeps nothing when a release carries a file its sums does not name refused the Release
  (metal#452, utilities-plugin#67). `attach` now downloads the published files into one folder, checks them against the
  sums it finds, adds `native.json` and the native programs by bare name, and rewrites `SHA256SUMS` over all twelve
  files, sorted, one bare name each, with no entry for `SHA256SUMS` itself or its signature. `gh release upload
  --clobber` replaces the two-file list, so the sums atomically grows to cover every asset.
- `scripts/release-sums.mjs` is the one writer and the one checker of that list: `sumsText` writes it, `sumsProblems`
  reports a file the folder lacks, a digest that does not match, a self-entry and a name that is not bare, and the
  `--check` flag applies it to a folder. `test/unit/release-sums.test.ts` holds the rules on a twelve-file release.
- A new `verify` job downloads every asset of the finished Release and holds it to the rule a host applies: each file
  but `SHA256SUMS` and `SHA256SUMS.minisig` is named in the sums, `sha256sum -c SHA256SUMS` passes over all of them, and
  the count is the twelve a native tag publishes, or the three a tag without a native run publishes.
- The install line pins `v0.0.8`.

## 0.0.0 (2026-12-07)

The v0.0.0 wave: the plugin is reset to 0.0.0 on plugin-contract v0.4.1.

- The release workflow calls the organisation's reusable plugin release, with bare-filename `SHA256SUMS` and no npm
  publish. The native programs are staged before the Release exists and attached by exact name afterwards.
- Every write is a declared action with a planning read and a commit: `plan_timer_set` and `timer_set`,
  `plan_timer_delete` and `timer_delete`, `plan_speech_synthesize` and `speech_synthesize`, `plan_native_install` and
  `native_install`, `plan_speech_install` and `speech_install`. Every action input property has a title.
- The manifest declares 34 methods, no sources and five actions.
- The docs site sets code in self-hosted OpenMono, with the four faces, the licence and its SHA-256 attribution.
- No product brand appears in the repository text, and a brand guard with a self-test runs in CI.
- The handler table and error hints name the planning read before the commit, and the changed text uses no
  contractions.
- The contract pin moves to `plugin-contract` v0.4.1, commit `ae5b758c92cc6652d8738ce130b766026cfbbabd`, over
  `git+https`: `package.json` names the tag, `package-lock.json` names the tag and the commit, `NOTICE` names the version,
  and `README.md` and `docs/reference/contract.md` name the tag and the commit. `docs/development/testing.md` keeps the
  tag and links to the contract page. `test/unit/contract-pin.test.ts` holds the tag, the `git+https` lockfile, the
  `NOTICE` heading, the absence of a product brand from `dist/index.js` and the absence of an em or en dash from
  `README.md` and the docs pages.
- plugin-contract v0.4.1 trusts an RPC method's output schema on OpenCode 2.4.1, removes the contract's default sign-in
  brand from the shipped bundle, and writes `none` rather than an em dash in the generated tables.

## 0.0.8 (2026-12-02, prepared before the 0.0.0 reset)

No method, option or behaviour changes. This version was prepared and never tagged; the 0.0.0 wave started the line
again.

- CI calls the org's reusable plugin CI, with the strict native build and the real-program tests in this repository's own
  `native` job, and the required `ci` check needs both. Release and docs call the org's reusable workflows too, pinned to
  the reviewed commit; the release keeps a second job that attaches the native programs `native_install` downloads.
- `npm run lint` runs Biome 2.6.9 over the repository with `biome.json`; the findings are fixed, or the scoped rules are
  named in `biome.json` and in the pull request that added them.
- The org defaults copied into this repository (`.github/ISSUE_TEMPLATE/`, `.github/PULL_REQUEST_TEMPLATE.md` and
  `SECURITY.md`) are deleted: they live once in `we-the-rebel-alliance/.github`.
- `plugin-contract` resolves over `git+https` in `package-lock.json`, and the `insteadOf` workaround is gone.
- `AGENTS.md` links the plugin standard and the contract at `docs/reference/`, and the docs site builds with
  `strict: true`.
- The `darwin-x64` native build runs on `macos-15-intel`: `macos-26-intel` is not a runner label.
- The `description` is 90 characters and ends without a full stop, and the install line pins `v0.0.8`.

## 0.0.3 (2026-12-01)

No method, option or behaviour changes.

- `cross-spawn` resolves to 7.1.2 through an override, past GHSA-ghv9-86vm-4v8m: `@opencode/util` 2.4.1 pins 7.0.6
  exactly, and 2.4.2 and 2.4.3 still do, so no update of the dependency carries the fix.
- The Release's `SHA256SUMS` names each file by its bare name, so `sha256sum -c SHA256SUMS` passes in the download
  folder, and the release job checks the sums before it creates the Release.
- The release builds `time-keep` and `weather-signal` from the public repositories that hold their pinned commits
  (`0dfc889`, `ae1dc3b`); the commits, and so the binaries, are unchanged (#56).

## 0.0.2 (2026-12-01)

No method, option or behaviour changes.

- The release job installs its native tools as CI does: with no passwordless sudo on our runner, `cmake` and `libclang`
  come from the pinned PyPI wheels, checksums included, and a runner that grants sudo still uses `apt-get`.
- `v0.0.1` has no Release: its run failed at "Native prerequisites", and a rerun at that tag would use the broken
  workflow.

## 0.0.1 (2026-12-01)

No method, option or behaviour changes.

- `README.md`: states the repository's contract and the standard sections, and pins `v0.0.1` in the install line.

## 0.0.0 (2026-11-25, first 0.0.0)

- Utilities for an OpenCode agent, on plugin-contract v0: 29 methods with no accounts, no sources and no actions.
- Exact times and time zones, dates, holidays, working days and project timers through the local `time-keep` program.
- Current, daily, hourly, planning-signal and summary weather through `weather-signal` and Open-Meteo, with the
  attribution every answer carries and an optional commercial key held by the `open-meteo` integration.
- On-device transcription and synthesis through the `utilities-speech` bridge; no audio leaves the machine.
- `native_install` and `speech_install` download the programs and speech files from this repository's release, pinned by
  SHA-256. When the installed package carries no `manifest/native.json`, the plugin fetches the release's `native.json`,
  checks it with the same parser and caches it under the plugin cache keyed by the tag. A read never downloads: with
  files missing it refuses with the install as the next step, so `read-only` stays read-only.
- `status` in the contract's shape and `diagnose` for the detailed state: module availability, the weather tier, the
  speech files and due timers.
- The two session stopgaps, `sessions` and `sessions_grep`: read-only status, spend, tokens and time windows over
  OpenCode's public session API, and exact-text search over OpenCode's SQLite database with masking and byte caps.
- `changed` after every write (`utilities.timers`, `utilities.speech`, `utilities.native`).
- The published JSON schema keeps a property named `format`: `time_now`'s answer includes it, and every zod-backed
  method's published schema is checked against its canonical property names. A real-binary matrix parses every offline
  time and timer answer with the register's own `z.fromJSONSchema` check.
- The real time-keep suite fails in CI when the native build is absent; a local checkout without Rust skips it with an
  explicit reason. CI runs the strict native build first.
- The release workflow attaches only `native.json` and the native programs from the tagged commit's native run. The
  release owner's bot carries the pinned speech engine/model bytes across a re-cut, and `native` runs on every master
  push so the run exists.
- Five skills (`utilities`, `utilities-time`, `utilities-weather`, `utilities-speech`, `utilities-sessions`), read from
  their `SKILL.md` front matter (YAML, including `>` and `|` block descriptions) and registered through
  `ctx.skill.transform` because OpenCode 2.4.1 does not load a plugin package's `skills/` folder itself.
- Generated documentation from the manifest, unit tests, a recorded conformance fixture, real 2.4.1 host tests for the
  skill descriptions, the block-scalar case and the parity test, and a pack test.
