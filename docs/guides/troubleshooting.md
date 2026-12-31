# Troubleshooting

Every failure reads `CODE: What happened. Next step: What to do.` Start with
`tools.utilities.diagnose`: it names each module, whether its program or speech file is present, the weather tier, the
due timers and the access level, with one next step.

## The tools are absent

`status` names the plugin's version and the OpenCode host range. If the plugin is not there at all, check that
`opencode.json` names the release tag and that OpenCode was restarted. An unknown option is `OPTIONS_INVALID`, and its
message names the option.

## `NATIVE_FILES_MISSING`

The time or weather program is not downloaded for this platform, or this copy of the plugin has no release manifest.
Preview it with `tools.utilities.plan_native_install`, then commit with `tools.utilities.native_install` and its planId.
In a checkout, run `npm run native:ensure` and build instead.

## `SPEECH_ASSETS_MISSING`

The speech engine or its models are not installed. Preview it with `tools.utilities.plan_speech_install`, then commit
with `tools.utilities.speech_install` and its planId, or pre-seed the files through the `speech.assetsDir` option, which
checks the same hashes and downloads nothing.

## `HOST_UNTESTED`

OpenCode is outside the tested versions. The plugin still starts and `status` reports it as untested; only a missing
required host function is refused, naming it. `allowUntestedHost` is accepted and ignored. A program or database that
does not match is refused separately.

## `WEATHER_KEY_REJECTED`

Open-Meteo rejected the connected API key. Run `/connect` and choose Open-Meteo to enter a valid key, or run
`opencode auth logout open-meteo` to use the free tier.

## `PERMISSION_DENIED`

The `access` level, a user permission rule or a project-scope check refused the call. `all` runs every non-denied
method, `ask-changes` asks before every mutating method, and `read-only` refuses every change; a user `deny` or a method's
`effect: deny` is final, so check
[configuration](../configuration.md) and the session's own rules. `sessions` and `sessions_grep` refuse another
directory or project than the host-verified project, including sibling directories, and refuse when no verified project
scope exists. An automation's ask is refused when nobody is there to answer it.

## `STATE_NOT_PRIVATE`

The state root is readable by other users. Run `chmod 700` on the `stateRoot` directory, or remove it so the plugin
recreates it privately.

## A time is ambiguous, skipped or offset

| Code | What it means | What to do |
|---|---|---|
| `TIME_AMBIGUOUS` | The local time happens twice at a daylight-saving change. | Add the offset the person means to the `datetime`, such as `2026-10-25T01:30:00+01:00`. |
| `TIME_NONEXISTENT` | The clocks skip that local time. | Use a time outside the change. |
| `TIME_OFFSET_MISMATCH` | The offset is not the one the source zone uses at that moment. | Remove the offset, or use the zone's own. |

A date-time without `Z` or an offset is read as UTC. For "3 pm my time", add the person's offset first.

## A holiday or working-day count is refused

`HOLIDAY_COVERAGE` means the call needs a year outside 2000 to 2030, which is the data's range. Use dates inside it, or
leave out `country` to count weekends only. A UK count without `region` treats Easter Monday and the August bank holiday
as working days; pass `England`, `Wales`, `Scotland` or `Northern Ireland`, and read `regional_holidays_not_skipped`
when it is not empty.

## A timer will not be set

`TIMER_EXISTS` means the name is taken: ask the person before previewing it again with `replace: true` and committing
with `timer_set`, or choose another name. `TIMER_QUOTA` and `TIMER_BYTE_QUOTA` mean the project's store is full, and
`plan_timer_delete` and `timer_delete` free room. Deleting a timer is irreversible: the record, description and tags
are gone and there is no undo; read the timer with `timer_get` first if you need its values to recreate it with
`plan_timer_set`. `TIMER_STATE_UNKNOWN` means the write may or may not have landed: read the timer before you retry.

## A recording is refused

| Code | What it means | What to do |
|---|---|---|
| `WAV_INVALID` | The file is not a WAV file. | Convert it: `ffmpeg -i in.m4a -ac 1 -ar 16000 -c:a pcm_s16le out.wav`. |
| `WAV_UNSUPPORTED` | The WAV is not 16-bit PCM at 8 to 48 kHz. | Convert it with the same command. |
| `AUDIO_DURATION_LIMIT` | The audio is longer than ten minutes. | Split it into shorter files. |
| `SOURCE_REJECTED` | The file is missing, too large, or a symbolic link. | Pass the path of a regular 16-bit PCM WAV of at most 20 MiB. |
| `OUTPUT_EXISTS` | A file is already at the synthesis path. | Choose another path, or delete the file first. |

## A session search is refused

`OUTPUT_LIMIT` means the answer would be too large: lower `limit`, or pass `from` and `to`. `CONTRACT_MISMATCH` means
OpenCode's database is not the schema the search reads: update the plugin, and use `opencode.session.search` meanwhile.
`OPERATION_FAILED` means the session list or database could not be read: check the `sessionsDatabasePath` option.

## Nothing above fits

`tools.utilities.diagnose` is the detailed answer, and its text is safe to share. To report a problem, use the
repository's [issue form](https://github.com/we-the-rebel-alliance/utilities-plugin/issues/new/choose). A security issue
goes through the organisation's
[security policy](https://github.com/we-the-rebel-alliance/.github/blob/master/SECURITY.md) instead.
