# Utilities plugin for OpenCode

<p class="subtitle">
Exact times, dates, holidays, timers, weather and on-device speech, so an agent stops guessing them.
</p>

Utilities gives an OpenCode agent the small, exact answers it otherwise guesses. It reads the time in a named zone, a
date's weekday and ISO week, a country's holidays and the working days between two dates, and the weather for a place.
It keeps project timers, transcribes a recording and speaks text on the machine, and reads past sessions for their
status and exact text. Every answer runs where the agent runs, except a weather request, and every tool says what it does
and what it refuses.

It is for a person who works in OpenCode and wants those answers to be right without a web search, a shell date, or a
second service. The plugin signs in to nothing, declares three private snapshot sources and five actions, and its one bus event is
`rpc.utilities.changed`; it is a tools-only plugin on
[plugin-contract](https://github.com/we-the-rebel-alliance/plugin-contract) v0.8.3 with manifest version 2.

## Start here

- [Installation](getting-started/installation.md) adds the plugin, the programs and, if you want it, speech.
- [Quick start](getting-started/quickstart.md) asks the first questions and sets the first timer.
- [Configuration](configuration.md) lists every option and an example.
- [Capabilities](capabilities.md) lists every method and the one bus event.
- [Troubleshooting](guides/troubleshooting.md) turns a refusal into the next step.

## Requirements

- OpenCode `2.6.7`. Another version starts and `status` reports it as untested; only a missing required host function is refused.
- Node 24 to build it. An install needs no build, because `dist/index.js` is committed.
- No weather key. The public free tier needs no key and is for non-commercial use only. An Open-Meteo
  commercial key is optional.

## What it is not

- **Not a scheduler.** A timer records a deadline and never alerts. An OpenCode automation calls `timer_check` on a
  cadence and does the notifying.
- **Not an account.** There is nothing to sign in to; the Open-Meteo key is an OpenCode integration, not an account.
- **Not a second copy of OpenCode's session tools.** `sessions` and `sessions_grep` are stopgaps for status, cost,
  tokens and exact text, and each names the feature that deletes it. To find or read a session, use
  `opencode.session.search` first.
