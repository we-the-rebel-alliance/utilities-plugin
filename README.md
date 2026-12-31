# Utilities plugin for OpenCode

<!-- header:start -->
<!-- header:meta {"title":"Utilities","tagline_1":"Local time, weather, speech and session lookup.","tagline_2":"Deterministic offline tools for OpenCode.","strip":"plugin-contract \u00b7 native speech \u00b7 OpenMono docs","licence":"MIT","lang":"TypeScript","has_release":true} -->

<div align="center">

[![ci](https://github.com/we-the-rebel-alliance/utilities-plugin/actions/workflows/ci.yml/badge.svg?branch=master)](https://github.com/we-the-rebel-alliance/utilities-plugin/actions/workflows/ci.yml)
[![docs](https://img.shields.io/badge/docs-mkdocs%20material-blue.svg)](https://we-the-rebel-alliance.github.io/utilities-plugin/)
[![release](https://img.shields.io/github/v/release/we-the-rebel-alliance/utilities-plugin?include_prereleases&label=release&logo=github)](https://github.com/we-the-rebel-alliance/utilities-plugin/releases)
[![licence](https://img.shields.io/badge/licence-MIT-yellow.svg)](LICENSE)
[![runtime](https://img.shields.io/badge/runtime-TypeScript-orange.svg)](#development)

</div>

```text
 _   _ _   _ _ _ _   _
| | | | |_(_) (_) |_(_) ___  ___
| | | | __| | | | __| |/ _ \/ __|
| |_| | |_| | | | |_| |  __/\__ \
 \___/ \__|_|_|_|\__|_|\___||___/

   Local time, weather, speech and session lookup.
   Deterministic offline tools for OpenCode.
```

<div align="center">

**Local time, weather, speech and session lookup. Deterministic offline tools for OpenCode.**
plugin-contract · native speech · OpenMono docs

[Docs](https://we-the-rebel-alliance.github.io/utilities-plugin/) · [Quickstart](#30-second-start) · [Contract](docs/reference/contract.md) · [Development](#development) · [Security](https://github.com/we-the-rebel-alliance/utilities-plugin/security/policy)

</div>

<!-- header:end -->

Utilities gives an OpenCode agent the small, exact answers it otherwise guesses: the time in a named zone, a date's
weekday and ISO week, holidays and working days, project timers, Open-Meteo weather, and on-device speech. Every answer
runs on the machine that runs the agent, except a weather request, and every tool says what it does and what it refuses.
It is a tools-only plugin on [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) v0.8.3 with
manifest version 2, for a person who wants those answers to be right without a web search or a second service.

## What it does

- **Tells the time and reads dates exactly.** `time_now` gives the time in the zones you name and in the machine's own,
  `time_convert` moves a local time between zones and names an ambiguous or skipped hour instead of guessing, and
  `time_calendar`, `time_add`, `time_between`, `time_zone_info`, `time_zones` and `time_format` cover the rest.
- **Checks holidays and counts working days.** `time_holidays` checks or lists a country's nationwide holidays, and
  `time_business_days` counts the working days between two dates or finds the next one, from 2000 to 2030.
- **Keeps project timers.** `plan_timer_set` previews a deadline for the current project and `timer_set` commits it;
  `timer_get`, `timer_list`, `timer_check`, `plan_timer_delete` and `timer_delete` read and manage it. A timer stores a
  deadline and never alerts or counts down on its own: an OpenCode automation checks it on a cadence. Deletion is
  irreversible and cannot be undone; read the timer first if its values are needed to set it again.
- **Answers weather questions.** `weather_current`, `weather_daily`, `weather_hourly`, `weather_summary` and
  `weather_demand_signal` answer from Open-Meteo's public free tier with the attribution its licence asks for, and
  `weather_geocode` settles a place name before the forecast. The free tier is for non-commercial use only and is
  rate-limited. With an Open-Meteo commercial key connected in OpenCode, calls use the `customer-` hosts instead.
- **Transcribes and speaks on this machine.** `speech_transcribe` turns a 16-bit PCM WAV into text with timed segments,
  `plan_speech_synthesize` previews the text to speak and `speech_synthesize` commits the spoken WAV, with a local engine
  and models and no service in the loop. Synthesis writes a file and never plays audio; playback is a separate user
  action.
- **Reads past sessions in this project.** `sessions` reports a window's outcome, cost and tokens, and `sessions_grep`
  searches tool calls, outputs and file touches for exact text, read-only, confined to the host-verified project.
  `sessions_grep` masks recognised credential patterns best-effort; other secrets can remain. Both are stopgaps, and each
  names the OpenCode feature that deletes it.

## Contract

- **For:** a person who works in OpenCode and wants exact local time, dates, holidays, working days, timers,
  Open-Meteo weather and on-device speech, plus read-only past-session status and exact-text search, without a web search
  or a second service. Every answer runs on the machine that runs the agent, except a weather request.
- **Not for:** a scheduler, an account or sign-in, a plugin runtime, a weather service or a general web search. OpenCode
  holds the automation, credential and session surfaces: an automation calls `timer_check` on a cadence,
  `opencode.session.search` finds and reads a session, and OpenCode keeps the optional Open-Meteo key. The plugin
  protocol is [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract)'s; the forecast is Open-Meteo's,
  and the `weather-signal` program in this repository reaches it; web search is
  [tavily-plugin](https://github.com/we-the-rebel-alliance/tavily-plugin)'s. `sessions` and `sessions_grep` are read-only
  stopgaps, and each names the OpenCode feature that deletes it.
- **Publishes:** the tag `v<version>` on the 0.0.x line and its GitHub Release, carrying the packed npm tarball of
  `@we-the-rebel-alliance/utilities-plugin`, `conformance.json` from plugin-kit on plugin-contract v0.8.3 and a
  `SHA256SUMS` that names every asset by bare file name, plus `native.json` at schema 1 with the `time-keep` and
  `weather-signal` programs it pins by SHA-256; a tag whose commit has no successful native run is not released. The
  release owner's bot adds the `utilities-speech` engines and the four speech files, each pinned by SHA-256 in
  `manifest/speech-assets.json`. The tag installs the committed `dist/index.js`, whose manifest is at
  `capabilities.version` 2 on plugin-contract v0.8.3; nothing is published to npm.
- **Consumes:** plugin-contract at `v0.8.3`, pinned in `package.json` by tag over `git+https` and in
  `package-lock.json` by commit `cccf84a31421717b335bde9f7d06bf86e5a863ec`; OpenCode's plugin API and SDK
  2.6.7, pinned by version and `sha512` integrity; `time-keep` and `weather-signal`, built from `native/time-keep` and
  `native/weather-signal` in this repository by `scripts/native-build.sh` with `--locked`; the speech bridge's
  `aurum-core` at revision
  `8e3b70fbb0c76add3cbcf7291098e88f2c8bea70`; and Open-Meteo's v1 public free tier, which carries no version pin.
  With a commercial key connected, calls go to Open-Meteo's `customer-` hosts.
- **Run by:** the OpenCode hosts that install it, a person's OpenCode and the host a product builds; not `deploy`.

### Connection display

Hosts can load `./package.json` and `./presentation.v1.json` from the installed package without starting the plugin.
Use `./icon.svg`, `./icon-128.png` or `./icon-256.png` for the plugin. Supply your own product name, logo and theme through
[the presentation API](https://github.com/we-the-rebel-alliance/plugin-contract/blob/v0.8.3/docs/reference/presentation.md).
This plugin declares no separate account flow. Check service and local prerequisites before showing it as ready.

## Highlights

- **Offline by default.** Time, dates, holidays, timers and speech run on this machine; only a weather call leaves it.
- **No accounts.** There is nothing to sign in to. The one optional credential is an Open-Meteo commercial key, held by
  OpenCode's `open-meteo` integration. The plugin passes it to the `weather-signal` program in its environment, for
  requests to Open-Meteo's `customer-` hosts. Without a key the public free tier works for non-commercial use.
- **A read never downloads.** With the programs or speech files missing, a read refuses `NATIVE_FILES_MISSING` or
  `SPEECH_ASSETS_MISSING` and names the planning read and install commit. `native_install` and `speech_install` are the
  only downloads, both admin actions that ask under `ask-changes` and are denied by `read-only`, and every file is pinned
  by size and SHA-256. Speech assets are pinned independently in `manifest/speech-assets.json`.
- **Access and consent.** `all` (the default) runs every non-denied method without a forced prompt, `ask-changes` asks
  before every mutating method, and `read-only` denies them; the person's OpenCode rules and a method's `effect: deny`
  always apply. On stock OpenCode, commits go through `ctx.permission.assert` and the plugin-local single-use journal; a
  host-supplied grant that fails verification still fails closed.
- **One manifest, three doors.** Every method is an agent tool, a Code Mode call and an RPC method, and five skills carry
  the call shapes instead of a pinned signature on every turn.
- **One supported host.** OpenCode `2.6.7` is the supported target with `tested` empty pending release
  qualification; other versions start and report untested status, refusing only when a required API is missing.
- **Three snapshot sources.** `utilities.timers` and `utilities.sessions` read this project's timers and recent sessions
  as tables, and `utilities.weather` reads current weather as a record for a scoped location. All three are private,
  free and read through existing handlers; the plugin declares no events feed.
- **Generated tables.** The capability and error tables below come from `package.json` `capabilities`, so the docs cannot
  drift from the manifest.

## 30-second start

```sh
opencode plugin add github:we-the-rebel-alliance/utilities-plugin#v0.0.14
opencode
```

Then ask the agent to preview `tools.utilities.plan_native_install` and commit `tools.utilities.native_install`, which
fetches the time and weather programs for this platform from the plugin's GitHub release, and for
`tools.utilities.time_now` with `timezones: ["Europe/London"]`.
[Quick start](docs/getting-started/quickstart.md) adds weather, speech and a timer.

## Documentation

The pages below build with `mkdocs build --strict` in CI and publish to GitHub Pages from `master`.

- **Getting started:** [installation](docs/getting-started/installation.md), [quick start](docs/getting-started/quickstart.md)
  and [configuration](docs/configuration.md).
- **Guides:** [accounts](docs/accounts.md), [automations](docs/automations.md) and
  [troubleshooting](docs/guides/troubleshooting.md).
- **Reference:** [contract](docs/reference/contract.md), [capabilities](docs/capabilities.md) and
  [security](docs/security.md).
- **Development:** [architecture](docs/architecture.md), [testing](docs/development/testing.md),
  [CI](docs/development/ci.md) and [release](docs/development/release.md).

## Capabilities

<!-- generated:capabilities -->
### Methods

| Method | Class | Accounts | Operations |
|---|---|---|---|
| `status` | read | none | none |
| `diagnose` | read | none | none |
| `sessions` | read | none | `sessions.list` |
| `sessions_grep` | read | none | `sessions.database` |
| `sessions_snapshot` | read | none | `sessions.list` |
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
| `timers_snapshot` | read | none | `time.timers.read` |
| `native_install` | admin | none | `native.files` |
| `weather_geocode` | read | none | `weather.geocode` |
| `weather_current` | read | none | `weather.forecast` |
| `weather_daily` | read | none | `weather.forecast` |
| `weather_hourly` | read | none | `weather.forecast` |
| `weather_demand_signal` | read | none | `weather.forecast` |
| `weather_summary` | read | none | `weather.forecast` |
| `weather_snapshot` | read | none | `weather.forecast` |
| `speech_transcribe` | read | none | `speech.transcribe` |
| `speech_synthesize` | export | none | `speech.synthesize` |
| `speech_install` | admin | none | `speech.files` |
| `plan_timer_set` | read | none | none |
| `plan_timer_delete` | read | none | none |
| `plan_speech_synthesize` | read | none | none |
| `plan_native_install` | read | none | none |
| `plan_speech_install` | read | none | none |

### Sources

| Source | Kind | Reads or output | Method | Category | Private | Operations | Cost |
|---|---|---|---|---|---|---|---|
| `utilities.timers` | snapshot | `table` | `timers_snapshot` | work | true | `time.timers.read` | free |
| `utilities.sessions` | snapshot | `table` | `sessions_snapshot` | session | true | `sessions.list` | free |
| `utilities.weather` | snapshot | `record` | `weather_snapshot` | web | true | `weather.forecast` | free |

### Actions

| Action | Effects | Preview | Commit |
|---|---|---|---|
| `utilities.timer.set` | local | `plan_timer_set` | `timer_set` |
| `utilities.timer.delete` | irreversible | `plan_timer_delete` | `timer_delete` |
| `utilities.speech.synthesize` | local | `plan_speech_synthesize` | `speech_synthesize` |
| `utilities.native.install` | local | `plan_native_install` | `native_install` |
| `utilities.speech.install` | local | `plan_speech_install` | `speech_install` |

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
| `NOT_FOUND` | the requested item does not exist |
| `SCHEMA_VIOLATION` | an answer does not keep the contract's shape |
| `PERMISSION_DENIED` | the person's grant does not cover the call, or the person declined the change |
| `PLAN_INVALID` | the plan is missing, or belongs to another method |
| `PLAN_USED` | the plan is already in flight or failed after starting |
| `GRANT_INVALID` | the action grant did not verify, or was already spent |
| `HOST_UNTESTED` | OpenCode is outside the plugin's tested range |
| `OPTIONS_INVALID` | the plugin's options do not match their schema |
| `UNAVAILABLE` | the provider could not be reached |
<!-- /generated:errors -->

## Development

Node 24 builds the plugin, and Bun 1.4 runs the pack test. The full native gate also needs Rust 1.96.0, a C toolchain,
`libclang-dev`, `cmake` and `pkg-config`; without them the check prints a `NATIVE_FILES_MISSING` notice and the tests
that need the real programs skip, while CI's `native` job builds them.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` is the gate CI runs: `native:ensure:optional`, Biome's lint, the typecheck, the brand guard, the
bundle, the unit tests, the pack test, `plugin-kit record --check` and `plugin-kit check`. `dist/index.js` is committed,
because a tag installs with no build, so run `npm run bundle` after a source change and commit it with the change. Build
the site the way CI does:

```sh
python3 -m venv .venv
.venv/bin/pip install -r docs/requirements.txt
.venv/bin/mkdocs build --strict
```

[CONTRIBUTING.md](CONTRIBUTING.md) has each step and the pull request rules, and [AGENTS.md](AGENTS.md) is the working
guide.

## Release

`v0.0.14` is a release for OpenCode 2.6.7. An annotated tag `v<version>` on a green commit of `master` starts
`release.yml`; the version and the `CHANGELOG.md` section are prepared in one pull request. Nothing is published to npm
and no published asset is ever replaced: a consumer pins the tag, and the committed `dist/index.js` is what the tag
installs.

## Licence

MIT. See [LICENSE](LICENSE).
