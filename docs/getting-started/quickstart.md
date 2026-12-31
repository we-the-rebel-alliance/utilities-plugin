# Quick start

After [installation](installation.md), ask OpenCode for something only these tools know. The agent loads the
`utilities-time`, `utilities-weather`, `utilities-speech` or `utilities-sessions` skill for the call shapes.

In Code Mode every method is `tools.utilities.<method>`, for example `await tools.utilities.time_now({})`; the agent also
sees each as a tool named `utilities_<method>`.

## Time, dates, holidays and working days

```text
What time is it in Tokyo and here?
```

```js
await tools.utilities.time_now({ timezones: ["Asia/Tokyo"] })
```

`time_now` reports each zone named and the machine's own zone, `machine_timezone`, with today's date. For a local time
somewhere else, `time_convert` takes both zones and the local date-time; at a daylight-saving change it answers
`TIME_AMBIGUOUS` with both offsets instead of guessing.

```js
await tools.utilities.time_business_days({
  mode: "between",
  from: "2026-04-01",
  to: "2026-04-30",
  country: "GB",
  region: "England",
})
```

`time_holidays` checks one date or lists a year. The data covers 2000 to 2030, and a country with regional holidays, such
as `GB`, needs its `region` so the count skips the right days.

## A timer

```js
const preview = await tools.utilities.plan_timer_set({
  name: "review the release",
  deadline: "2026-12-01T09:00:00Z",
  tags: ["release"],
})
await tools.utilities.timer_set({ planId: preview.planId })
```

The preview names the timer that will be written and writes nothing. A timer belongs to the current project and never
alerts on its own. An OpenCode automation calls `timer_check` on a cadence and does the notifying:

```js
await tools.utilities.timer_check({ limit: 20 })
```

`timer_get` and `timer_list` read one or many; `plan_timer_delete` previews a removal and `timer_delete` commits it.
Deleting a timer is irreversible and cannot be undone; read it first if you need its values to set it again. A timer
stores a deadline, not a countdown or an alert. [Automations](../automations.md) has the whole recipe.

## Weather

```js
await tools.utilities.weather_current({ location: "Lisbon", country: "PT" })
await tools.utilities.weather_daily({ location: "38.72,-9.14", days: 5 })
```

A place name several places share needs `weather_geocode` first, so the person chooses the match. Every answer that uses
the data credits Open-Meteo, as its licence asks: "Weather data by Open-Meteo.com (CC BY 4.0)". Without a key the public
free tier is for non-commercial use only and is rate-limited. A connected Open-Meteo commercial key is used
instead when there is one.

## Speech

```js
await tools.utilities.speech_transcribe({ path: "notes.wav" })
const preview = await tools.utilities.plan_speech_synthesize({ text: "The build is green.", voice: "Luna", path: "build.wav" })
await tools.utilities.speech_synthesize({ planId: preview.planId })
```

Transcription takes a 16-bit PCM WAV of up to 20 MiB and ten minutes and answers `text`, `language`, `duration_secs` and
timed segments. The preview names the text, voice and file, and the commit writes the WAV in one of eight voices, Luna by
default. Both run on this machine, with the engine and models that `speech_install` put there.

## Past sessions

```js
await tools.utilities.sessions({ window: { days: 7 } })
await tools.utilities.sessions_grep({ text: "npm ERR!", from: "2026-11-01" })
```

`sessions` reports each session's outcome, cost and tokens, and `sessions_grep` matches text literally in tool calls,
outputs and file touches, read-only. Both are confined to the host-verified project: an omitted directory stays in this
location, an explicit directory outside the project is refused with `PERMISSION_DENIED`, and `sessions_grep` masks
recognised credential patterns on a best-effort basis only. Both are stopgaps: to find or read a session, use
`opencode.session.search` first.

## Access levels

Reads always run. Under `all` (the default) every non-denied method runs without a forced prompt, including writes,
exports and admin actions. `ask-changes` asks before every mutating method (`timer_set`, `timer_delete`,
`speech_synthesize`, `native_install`, `speech_install`), and `read-only` denies them. The person's OpenCode permission
rules and a method's `effect: deny` always apply. Their `plan_*` previews are reads, so they run under every level and
write nothing.

| `access` | Reads and `plan_*` | `timer_set` (write) | `timer_delete`, `speech_synthesize` | `native_install`, `speech_install` |
|---|---|---|---|---|
| `all` (default) | run | run | run | run |
| `ask-changes` | run | ask | ask | ask |
| `read-only` | run | denied | denied | denied |

[Configuration](../configuration.md) has every option and an example.

## Next

- [Capabilities](../capabilities.md): every method, its class and its operations.
- [Troubleshooting](../guides/troubleshooting.md): the refusal and its next step.
- [Security](../security.md): what leaves the machine.
