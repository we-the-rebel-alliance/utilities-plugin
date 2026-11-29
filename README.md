# Utilities plugin for OpenCode

[![ci](https://github.com/we-the-rebel-alliance/utilities-plugin/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/utilities-plugin/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg?logo=materialformkdocs&logoColor=white)](https://we-the-rebel-alliance.github.io/utilities-plugin/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/utilities-plugin?label=release&logo=github)](https://github.com/we-the-rebel-alliance/utilities-plugin/releases/latest)
[![licence](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)

Utilities gives an OpenCode agent the small, exact answers it otherwise guesses: the time in a named zone, a date's
weekday and ISO week, holidays and working days, project timers, Open-Meteo weather, and on-device speech. Every answer
runs on the machine that runs the agent, except a weather request, and every tool says what it does and what it refuses.
It is a tools-only plugin on [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) v0, for a person
who wants those answers to be right without a web search or a second service.

## What it does

- **Tells the time and reads dates exactly.** `time_now` gives the time in the zones you name and in the machine's own,
  `time_convert` moves a local time between zones and names an ambiguous or skipped hour instead of guessing, and
  `time_calendar`, `time_add`, `time_between`, `time_zone_info`, `time_zones` and `time_format` cover the rest.
- **Checks holidays and counts working days.** `time_holidays` checks or lists a country's nationwide holidays, and
  `time_business_days` counts the working days between two dates or finds the next one, from 2000 to 2030.
- **Keeps project timers.** `timer_set` records a deadline for the current project, and `timer_get`, `timer_list`,
  `timer_check` and `timer_delete` read and manage it. A timer never alerts on its own: an OpenCode automation checks it
  on a cadence.
- **Answers weather questions.** `weather_current`, `weather_daily`, `weather_hourly`, `weather_summary` and
  `weather_demand_signal` answer from Open-Meteo with the attribution its licence asks for, and `weather_geocode` settles
  a place name before the forecast.
- **Transcribes and speaks on this machine.** `speech_transcribe` turns a 16-bit PCM WAV into text with timed segments,
  and `speech_synthesize` writes text to a spoken WAV, with a local engine and models and no service in the loop.
- **Reads past sessions.** `sessions` reports a window's outcome, cost and tokens, and `sessions_grep` searches tool
  calls, outputs and file touches for exact text, read-only. Both are stopgaps, and each names the OpenCode feature that
  deletes it.

## Highlights

- **Offline by default.** Time, dates, holidays, timers and speech run on this machine; only a weather call leaves it.
- **No accounts.** There is nothing to sign in to. The one optional credential is an Open-Meteo commercial key, held by
  OpenCode's `open-meteo` integration, and the free tier works without it for non-commercial use.
- **A read never downloads.** With the programs or speech files missing, a read refuses `NATIVE_FILES_MISSING` or
  `SPEECH_ASSETS_MISSING` and names the install method. `native_install` and `speech_install` are the only downloads, and
  every file is pinned by size and SHA-256.
- **Three access levels.** `all`, `ask-changes` and `read-only` decide what a change may do, and a later rule or a `deny`
  still wins.
- **One manifest, three doors.** Every method is an agent tool, a Code Mode call and an RPC method, and five skills carry
  the call shapes instead of a pinned signature on every turn.
- **A tested host range.** `>=2.4.1 <2.5.0`, checked before anything registers, with `HOST_UNTESTED` outside it.
- **Generated tables.** The capability and error tables below come from `package.json` `capabilities`, so the docs cannot
  drift from the manifest.

## 30-second start

```sh
opencode plugin add github:we-the-rebel-alliance/utilities-plugin#v0.0.0
opencode
```

Then ask the agent for `tools.utilities.native_install` once, which fetches the time and weather programs for this
platform from the plugin's GitHub release, and for `tools.utilities.time_now` with `timezones: ["Europe/London"]`.
[Quick start](docs/getting-started/quickstart.md) adds weather, speech and a timer.

## Documentation

The pages below build with `mkdocs build --strict` in CI and publish to GitHub Pages from `master`.

- **Getting started:** [installation](docs/getting-started/installation.md), [quick start](docs/getting-started/quickstart.md)
  and [configuration](docs/configuration.md).
- **Guides:** [accounts](docs/accounts.md), [automations](docs/automations.md) and
  [troubleshooting](docs/guides/troubleshooting.md).
- **Reference:** [capabilities](docs/capabilities.md) and [security](docs/security.md).
- **Development:** [architecture](docs/architecture.md), [testing](docs/development/testing.md),
  [CI](docs/development/ci.md) and [release](docs/development/release.md).

## Development

Node 24 builds the plugin, and Bun 1.4 runs the pack test. The full native gate also needs Rust 1.96.0, a C toolchain,
`libclang-dev`, `cmake` and `pkg-config`; without them the check prints a `NATIVE_FILES_MISSING` notice and the tests
that need the real programs skip, while CI and the release build them.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` is the gate CI runs: `native:ensure:optional`, the typecheck, the bundle, the unit tests, the pack test,
`plugin-kit record --check` and `plugin-kit check`. `dist/index.js` is committed, because a tag installs with no build,
so run `npm run bundle` after a source change and commit it with the change. Build the site the way CI does:

```sh
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

[CONTRIBUTING.md](CONTRIBUTING.md) has each step and the pull request rules, and [AGENTS.md](AGENTS.md) is the working
guide.

## Release

A release is the tag `v<version>` on a `master` commit whose CI passed. The version and the `CHANGELOG.md` section are
prepared in a `chore(release): prepare vX.Y.Z` pull request. The owner then runs `npx plugin-kit release <version>` on
that `master` commit, which checks the gate and cuts the tag locally, and pushes it; only the 0.0.x line releases. The
release workflow checks the tag again, runs the gate, packs the tarball with the conformance report and `SHA256SUMS`, and
attaches the native programs and `native.json` from the tagged commit's native run when that run exists. Nothing is
published to npm: a consumer pins the tag, and the committed `dist/index.js` is what the tag installs.

## Licence

MIT. See [LICENSE](LICENSE).

## Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | — |
| `diagnose` | read | none | — |
| `sessions` | read | none | `sessions.list` |
| `sessions_grep` | read | none | `sessions.database` |
| `time_now` | read | none | `time.local` |
| `time_zones` | read | none | `time.local` |
| `time_zone_info` | read | none | `time.local` |
| `time_convert` | read | none | `time.local` |
| `time_calendar` | read | none | `time.local` |
| `time_add` | read | none | `time.local` |
| `time_between` | read | none | `time.local` |
| `time_format` | read | none | `time.local` |
| `time_holidays` | read | none | `time.local` |
| `time_business_days` | read | none | `time.local` |
| `timer_set` | write | none | `time.timers.write` |
| `timer_get` | read | none | `time.timers.read` |
| `timer_list` | read | none | `time.timers.read` |
| `timer_check` | read | none | `time.timers.read` |
| `timer_delete` | delete | none | `time.timers.delete` |
| `native_install` | admin | none | `native.files` |
| `weather_geocode` | read | none | `weather.geocode` |
| `weather_current` | read | none | `weather.forecast` |
| `weather_daily` | read | none | `weather.forecast` |
| `weather_hourly` | read | none | `weather.forecast` |
| `weather_demand_signal` | read | none | `weather.forecast` |
| `weather_summary` | read | none | `weather.forecast` |
| `speech_transcribe` | read | none | `speech.transcribe` |
| `speech_synthesize` | export | none | `speech.synthesize` |
| `speech_install` | admin | none | `speech.files` |

### Sources

| Source | Kind | Reads or output | Method | Cost |
|---|---|---|---|---|

### Actions

None.

### Bus events

`rpc.utilities.changed`
<!-- /generated:capabilities -->

## Errors

Every failure reads `CODE: What happened. Next step: What to do.` The provider's own code is kept at the front of the
sentence, so a tool can say `INPUT_INVALID: TIME_AMBIGUOUS: …` while the envelope stays on the contract's table.

<!-- generated:errors -->
| Code | Meaning |
|---|---|
| `NEEDS_SIGN_IN` | the account is not signed in |
| `SCOPE_MISSING` | the call needs a scope the person has not confirmed |
| `ACCOUNT_REQUIRED` | the plugin serves several accounts and the call names none |
| `ACCOUNT_UNKNOWN` | the call names an alias the plugin does not serve |
| `ACCOUNT_MISMATCH` | the item belongs to another account |
| `CURSOR_INVALID` | the cursor is malformed, or belongs to another source, account or scope |
| `CURSOR_EXPIRED` | the provider no longer keeps the history the cursor names |
| `RATE_LIMITED` | the provider asked the plugin to slow down |
| `BUDGET_EXCEEDED` | the read would cost more than the person allows |
| `SOURCE_DISABLED` | the person turned this source or action off |
| `TOO_LARGE` | the answer is larger than the source's maxBytes |
| `INPUT_INVALID` | the input does not match the method's schema |
| `SOURCE_UNKNOWN` | the plugin declares no such source |
| `SCHEMA_VIOLATION` | an answer does not keep the contract's shape |
| `PERMISSION_DENIED` | the person's grant does not cover the call |
| `PLAN_INVALID` | the plan is missing, or belongs to another method |
| `PLAN_USED` | the plan was already used by an earlier commit |
| `GRANT_INVALID` | the action grant did not verify, or was already spent |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested range |
| `OPTIONS_INVALID` | the plugin's options do not match their schema |
| `UNAVAILABLE` | the provider could not be reached |
<!-- /generated:errors -->
