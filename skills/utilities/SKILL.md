---
name: utilities
description: Exact times, dates, holidays, working days, timers, Open-Meteo public free-tier weather, on-device WAV speech and read-only session lookups. Load a topic skill for call shapes. Not for charts (Charts), cloud machines (Boxd) or hosted speech (Speech); find sessions with opencode.session.search.
---
# Utilities

Utilities answers the small questions an agent gets wrong by guessing: what time it is somewhere, which weekday a date
is, whether a day is a holiday, how many working days are between two dates, when a timer is due, what the weather is,
and what a recording says. The time, timer and speech work runs on this machine; only weather leaves it.

## The topic skills

| Skill | For |
|---|---|
| `utilities-time` | `utilities_time_now`, `utilities_time_convert`, `utilities_time_holidays`, `utilities_time_business_days`, `utilities_timer_check` and the other time and timer tools |
| `utilities-weather` | `utilities_weather_geocode`, `utilities_weather_current`, `utilities_weather_daily`, `utilities_weather_hourly`, `utilities_weather_demand_signal`, `utilities_weather_summary` |
| `utilities-speech` | `utilities_speech_transcribe`, `utilities_plan_speech_synthesize`, `utilities_speech_synthesize`, `utilities_speech_install` |
| `utilities-sessions` | `utilities_sessions`, `utilities_sessions_grep`: read-only past-session status and exact-text search |

`utilities_diagnose` answers "what works here, and why not": module availability, the weather tier, the speech files,
due timers and the access level. Call it when a Utilities tool is missing or fails.

## Sources and actions

Three private, free snapshot sources read this project's own state through existing methods:

| Source | Output | Method | Reads |
|---|---|---|---|
| `utilities.timers` | table | `timers_snapshot` | this project's timers |
| `utilities.sessions` | table | `sessions_snapshot` | this project's recent sessions |
| `utilities.weather` | record | `weather_snapshot` | current weather for the scoped `location` |

The three sources are snapshots; the plugin declares no events source.

Five declared actions each pair a planning read with a commit. Every action is `reversible: false`: `utilities.timer.delete`
has `effects: ["irreversible"]`, and the other four have `effects: ["local"]`.

| Action | Preview | Commit |
|---|---|---|
| `utilities.timer.set` | `plan_timer_set` | `timer_set` |
| `utilities.timer.delete` | `plan_timer_delete` | `timer_delete` |
| `utilities.speech.synthesize` | `plan_speech_synthesize` | `speech_synthesize` |
| `utilities.native.install` | `plan_native_install` | `native_install` |
| `utilities.speech.install` | `plan_speech_install` | `speech_install` |

A write emits `rpc.utilities.changed`.

## Owners

- **Finding or reading a past session:** `opencode.session.search` and `opencode.session.read` first. `utilities_sessions`
  and `utilities_sessions_grep` are stopgaps for status, spend and exact text only.
- **Remembering something across sessions:** Memory, not Utilities.
- **Scheduled or recurring work:** an OpenCode automation that calls a Utilities method; timers themselves never alert.
- **Charts, diagrams or dashboards:** the Charts plugin, not Utilities.
- **Cloud machines and commands:** Boxd, not Utilities.
- **Hosted or multi-provider speech:** the Speech plugin, not Utilities; Utilities speech is local WAV transcription and
  synthesis only.
- **Weather:** Open-Meteo through the `utilities-weather` tools, on the public free tier or with the commercial key
  connected in OpenCode; do not fetch a weather site for the same answer.

## Access and errors

Reads always run. Under `access: all` (the default) every non-denied method runs, including the timer changes,
speech synthesis and the two installs. Under `ask-changes` every mutating method (`utilities_timer_set`,
`utilities_timer_delete`, `utilities_speech_synthesize`, `utilities_native_install`, `utilities_speech_install`) asks
first, and `read-only` denies them. The person's OpenCode permission rules and a method's `effect: deny` always apply.
A read that needs a program or a speech file refuses `NATIVE_FILES_MISSING` or `SPEECH_ASSETS_MISSING` and names the
install method; it never downloads by itself.

Every failure reads `CODE: What happened. Next step: What to do.` Do what the next step says, and do not retry a
refusal unchanged: `INPUT_INVALID` names the field and rule, `PERMISSION_DENIED` means the person's rules refuse it,
and `UNAVAILABLE` is the catch-all with the provider's own code at the front.
