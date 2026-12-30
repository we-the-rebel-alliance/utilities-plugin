# Contract

Utilities is the OpenCode plugin that gives an agent exact local time, dates, holidays, working days, timers, Open-Meteo
weather and on-device speech, plus two read-only session stopgaps. This page states its contract in full: what it is
for, what it is not for, what it publishes, what it consumes and who runs it. The
[README](https://github.com/we-the-rebel-alliance/utilities-plugin#readme) states the same in brief.

## For

A person who works in OpenCode and wants those answers to be right without a web search, a shell `date`, or a second
service. It reads the time in a named zone, a date's weekday and ISO week, a country's holidays and the working days
between two dates, and the weather for a place. It keeps project timers, transcribes a recording and speaks text on the
machine, and reads past sessions for their status and exact text. Every answer runs where the agent runs, except a
weather request. The plugin signs in to nothing, declares three private snapshot sources and five actions, and its one bus event is
`rpc.utilities.changed`. Each action is a planning read that previews the write and a commit that takes only the planId.

## Not for

Utilities is not a scheduler, an account or sign-in, a plugin runtime, a weather service or a general web search.
OpenCode holds the automation, credential and session surfaces: an automation calls `timer_check` on a cadence,
`opencode.session.search` finds and reads a session, and OpenCode keeps the optional Open-Meteo key.

[plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) holds the plugin protocol, the conformance
suite and the fence. [OpenCode](https://github.com/sst/opencode) hosts and loads the plugin.
[Open-Meteo](https://open-meteo.com/) holds the forecast, and the `weather-signal` program in this repository reaches it.
[tavily-plugin](https://github.com/we-the-rebel-alliance/tavily-plugin) holds web search. The `sessions` and
`sessions_grep` methods are read-only stopgaps, and each names the OpenCode feature that deletes it.

## Publishes

An annotated tag `v<version>` on a green commit of `master` starts `release.yml`. `v0.0.14` is a release for OpenCode
2.6.7. The Release carries:

| File | What it is |
|---|---|
| the packed tarball of `@we-the-rebel-alliance/utilities-plugin` | the package at the tag's version, with its committed `dist/index.js`, skills, assets and manifest |
| `conformance.json` | the plugin-kit conformance report, on plugin-contract v0.8.3 |
| `SHA256SUMS` | every asset's SHA-256 digest, by bare file name, except its own and its signature's; a file the release carries and the sums omits is a release a host refuses |
| `native.json` and the programs it pins | the native manifest at schema 1, and `time-keep` and `weather-signal` for each platform, each pinned by SHA-256; present in every Release, because a tag whose commit has no successful native run is not released |
| `utilities-speech-*` and the four speech files | the on-device speech engines and speech files, each pinned by SHA-256 in `manifest/speech-assets.json`; placed by the release owner's bot, not the release workflow |

A consumer pins the tag, `github:we-the-rebel-alliance/utilities-plugin#v0.0.14`, and installs it with
`opencode plugin add`. The tag runs with no build and no runtime dependency. Its manifest is at `capabilities.version` 2
on plugin-contract v0.8.3, under the RPC id `utilities`, the tool namespace `utilities` and the bus event
`rpc.utilities.changed`. Nothing is published to npm. The docs site is published to GitHub Pages from `master`, not as a
release artefact.

## Consumes

| What | Pin |
|---|---|
| [plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) v0.8.3 | the tag `#v0.8.3` over `git+https` in `package.json`, and commit `cccf84a31421717b335bde9f7d06bf86e5a863ec` in `package-lock.json`; a development dependency bundled into `dist/index.js` |
| OpenCode's plugin API and SDK 2.6.7 | the exact version and `sha512` integrity in `package-lock.json`; the supported host is `2.6.7`, other versions start and are reported as untested, and `tested` is empty |
| `time-keep` | the crate at `native/time-keep` in this repository, built by `native.yml` with `--locked`; each released program is pinned by SHA-256 in `native.json` |
| `weather-signal` | the crate at `native/weather-signal` in this repository, built by `native.yml` with `--locked`; each released program is pinned by SHA-256 in `native.json` |
| [aurum-core](https://github.com/joe-broadhead/aurum) | revision `8e3b70fbb0c76add3cbcf7291098e88f2c8bea70` in `native/speech-bridge/Cargo.toml` and `Cargo.lock`; the released speech engine is pinned by SHA-256 in `manifest/speech-assets.json` |
| [Open-Meteo](https://open-meteo.com/) API v1 | the vendor's live public free tier hosts named in `src/provider/modules/weather/argv.ts`; it carries no version pin. The optional commercial key is an OpenCode integration and selects the `customer-` hosts |

The speech engine also builds ONNX Runtime 1.28.0 and fetches the four speech files; `native/onnx-provenance.json` pins
the runtime and its distributions by SHA-256, and `manifest/speech-assets.json` pins each speech file by URL commit and
SHA-256.

## Run by

The OpenCode hosts that install it: a person's own OpenCode and the host a product builds. `deploy` does not run it,
because the host that wants it installs it, not a service deployment.

## The line in code

Utilities imports the public `@opencode/plugin` 2.6.7 API and plugin-contract's `register`, `manifest`, `accounts` and
`access` modules; esbuild bundles plugin-contract into `dist/index.js` and keeps the host API external, because OpenCode
provides it. It runs `time-keep` and `weather-signal` as programs built from the crates in this repository, and builds the
`utilities-speech` bridge in `native/speech-bridge` over `aurum-core`. It imports no host, app or other plugin's
internals.

Its one read of the host's disk is `sessions_grep`'s read-only SQLite connection, the standard's documented exception;
both session stopgaps are confined to the host-verified project directory and project id, include nested session paths
without sibling leaks, allow `..foo` as a directory name, and refuse another directory, project or missing authority with
`PERMISSION_DENIED` without echoing the refused path or project id. Their pattern masking is best-effort rather than a
secret guarantee. The plugin declares three private snapshot sources, all read through existing handlers: `utilities.timers`
(a table of this project's timers), `utilities.sessions` (a table of this project's recent sessions) and `utilities.weather`
(a current-weather record for a location bound to the source scope key `location`). It declares no events feed and no source
brokers content. Time, timers, speech, the session stopgaps and the timer and session snapshots stay on this machine;
only a weather call or the weather snapshot sends a place name or coordinates to Open-Meteo through `weather-signal`: to
the public free tier, or with a connected commercial key, passed in the program's environment, to the `customer-` hosts.
The subscription is not modelled as metered USD spend. `native_install` and `speech_install` fetch pinned release files
from this repository's GitHub Release. Speech assets carry their own pinned `v0.0.0` URLs and SHA-256 hashes in
`manifest/speech-assets.json`; native program manifests and release URLs use `v<version>`. Every action has a title,
description and `reversible: false`, and no account sign-in is presented; four have `effects: ["local"]` and
`utilities.timer.delete` has `effects: ["irreversible"]`. Under
`options.access: "all"` (the default) every non-denied method runs without a forced prompt; `ask-changes` asks before
every mutating method and `read-only` denies them. The person's OpenCode permission rules and a method's `effect: "deny"`
always apply. Production passes no grant wiring: the plugin trusts no `ctx.authority`, so grant-bearing calls fail closed
until the real shared join exists.
