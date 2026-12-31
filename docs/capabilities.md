# Capabilities

Every method and bus event the manifest declares.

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

## Notes

- **The provider methods** (`time_*`, `timer_*`, `weather_*`, `speech_*`) run a local program after parsing the input
  with the provider's own schema. `time-keep` runs time, date, holiday and timer calls; `weather-signal` runs the
  Open-Meteo public free tier calls; the `utilities-speech` bridge runs transcription and synthesis. The time and weather
  programs are installed by `native_install`, the speech engine and models by `speech_install`. A connected Open-Meteo
  commercial key selects the `customer-` hosts; its subscription is not represented as metered USD spend.
- **`timer_set` is `write` and `timer_delete` is `delete`.** Both change this project's timer store and both emit
  `rpc.utilities.changed` for the timer capability after the change. A timer stores a deadline record: it never alerts
  or counts down on its own, so `timer_check` reports due and overdue timers when an automation or agent asks. Deleting a
  timer is irreversible: its record, description and tags are discarded permanently and there is no undo action; read
  it with `timer_get` first if the values are needed to recreate it with `plan_timer_set`. `speech_synthesize` is
  `export`: the WAV leaves the plugin, and it emits `changed` for the speech capability. It writes a file and never
  plays audio; playback is a separate user action. Each is the commit of a declared action: its planning read
  (`plan_timer_set`, `plan_timer_delete`, `plan_speech_synthesize`) shows what will be written, writes nothing, and
  answers the planId the commit takes. The plan and its commit replay once across a restart without repeating the
  write, and `plan_timer_delete` names the deletion as permanent. Under `access: "all"` (the default) every non-denied
  method runs without a forced prompt; `ask-changes` asks before every mutating method (`timer_set`, `timer_delete`,
  `speech_synthesize`, `native_install`, `speech_install`), and `read-only` denies them. The person's OpenCode
  permission rules and a method's `effect: "deny"` always apply.
- **`native_install` and `speech_install` are `admin`.** They download pinned files from this repository's release. A
  read never downloads: it refuses with `NATIVE_FILES_MISSING` or `SPEECH_ASSETS_MISSING` and names the install method.
  Both are commits too: `plan_native_install` and `plan_speech_install` name the platform and the files first. Speech
  assets have their own URL and SHA-256 pins in `manifest/speech-assets.json`, independent of the native program tag.
- **The two session stopgaps are `read`.** `sessions` uses OpenCode's public session list and get; `sessions_grep` opens
  OpenCode's SQLite database read-only and refuses on an unknown schema. Both are confined to the host-verified project
  directory and project id: an omitted directory uses this location's verified directory, nested session paths stay in
  scope without sibling leaks, `..foo` is a legitimate directory name, an explicit directory outside the project is
  refused with `PERMISSION_DENIED` without echoing the path, and missing authority fails closed. `sessions_grep` applies
  best-effort pattern masking for recognised credential shapes and caps its answer in bytes; other secrets may remain,
  so results are always untrusted data.
- **`status` and `diagnose`.** `status` is the contract's own answer (§11). `diagnose` is the detailed one: module
  availability, the weather tier, the speech files, due timers, the access level and each stopgap's deletion criterion.
- **Speech paths.** A file outside the verified project passed to `speech_transcribe` is read as the session's agent, so the host may ask for permission.
- **No pinned methods.** Every call shape lives in a skill, so Code Mode sends no signature on every turn.
- **Three snapshot sources.** `utilities.timers` (`timers_snapshot`) reads a table of this project's timers,
  `utilities.sessions` (`sessions_snapshot`) reads a table of this project's recent sessions, and `utilities.weather`
  (`weather_snapshot`) reads a current-weather record for a location bound to the source scope key `location`. All three
  are private, free, read-only snapshots over existing handlers; no events feed is declared.
- **Four local actions and one irreversible action.** The five writes are declared actions, each with a title, a
  one-sentence description, `reversible: false` (there is no undo action), titled inputs, the planning read that
  previews it and the commit that takes only the planId. Four have `effects: ["local"]`; `utilities.timer.delete` has
  `effects: ["irreversible"]`, because a deleted timer's record, description and tags cannot be recovered and it must
  be set again from known values. The timer actions name `utilities.timers` in `appliesTo`. The preview writes nothing
  and every commit emits one `changed` event.
