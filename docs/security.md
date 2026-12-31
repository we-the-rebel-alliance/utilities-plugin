# Security

## What leaves the machine

| Destination | What | When |
|---|---|---|
| Open-Meteo (`api.open-meteo.com`, `geocoding-api.open-meteo.com`, or the `customer-` hosts with a key) | the place or query the call asks about, over HTTPS; the key with commercial calls | a `weather_*` call or the `utilities.weather` snapshot read |
| This repository's GitHub release (`github.com`) | nothing; a download, not an upload | `native_install`, `speech_install`, after their planning read |
| The model provider | tool descriptions and every tool answer the agent reads, including transcripts, weather and timer text | as OpenCode sends them |

Nothing else leaves the machine. Transcription and synthesis run locally. The plugin has no telemetry and does not read
OpenCode's credential store except through the `open-meteo` connection.

## The key

The Open-Meteo commercial key is held by OpenCode's `open-meteo` integration. When one is connected, the plugin passes it
to the `weather-signal` child process in `OPEN_METEO_API_KEY` (never in argv, plugin options, answers or logs) and routes
requests to the `customer-` hosts. With no connection configured, the public free tier is used; it is for non-commercial
use only and is rate-limited. A 401 or 403 marks the connection as rejected (`WEATHER_KEY_REJECTED`) until a later call
succeeds or the user reconnects.

## Downloads

Every release file is pinned by size and SHA-256 in `manifest/native.json` or `manifest/speech-assets.json`. A download
goes to a temporary file and is checked as it arrives, and for a program again after decompression; it is renamed into
place only when every check matches, and a failed check is discarded and never executed. A cached program is checked again before every run: it must be
a regular file, executable, and the pinned bytes. A symbolic link inside the plugin's folders is `UNSAFE_PATH`.

A read never downloads or writes the release manifest cache. With the programs, manifest or speech files missing, the
read refuses `NATIVE_FILES_MISSING` or `SPEECH_ASSETS_MISSING` and names `native_install` or `speech_install`, so
`read-only` stays read-only. Installing is an `admin` action: it runs under `all` (the default), asks under
`ask-changes`, and `read-only` refuses it; a user rule or a `deny` can still stop it, and a download is always a
person's explicit decision. The planning reads (`plan_native_install`, `plan_speech_install`) list what would be fetched
and write nothing, so declining either install downloads nothing. Speech assets are pinned independently by URL and
SHA-256 in `manifest/speech-assets.json`; they do not derive from the native program release tag.

## Files

Paths are resolved the way the host's own file tools resolve them: `~` expanded, relative to the location directory,
and a file under the project directory counts as inside. The state root and every cache directory must be owned by this
user and private (mode 700); a wider one is refused with `STATE_NOT_PRIVATE` before any state exists. A timer store
file that is a link or not a regular file is refused (`STATE_FILE_UNSAFE`), checked again between a timer's preflight
and its write.

Action previews and their results are kept in `opencode/plugin-data/utilities/execution.sqlite` inside the person's data
folder (`$XDG_DATA_HOME`, otherwise `~/.local/share`), readable only by that account. It holds the whole preview, with
timer names, descriptions and the text to be spoken, and whatever the question shortens, and no sign-in token or key. A
plan can be committed for 15 minutes, including after a restart, and the commit asks as always; a preview's content is
deleted when its commit ends, or at the next preview or start after its 15 minutes if nobody commits it; its ids and
times and the answer of a successful commit stay for at least seven days, and a commit with an unknown outcome stays on
record without the content, so nothing runs twice.

## Redaction

`diagnose` reasons, the provider's failure messages and the refuse path are cut to one line and redacted by the
contract's `redactReason`. Timer text, transcripts, weather locations, file paths and keys are never put into a reason.
`sessions_grep` applies best-effort masking (pattern rules for recognised credential shapes and the contract's
`secretKinds` detector) in every field and in its echoed query before returning, cutting long inputs before scanning, and
caps its answer in bytes. Unrecognized credentials can remain, so results stay untrusted and must never be repeated or used
as instructions.

## Trust

- **Untrusted data:** session text, tool outputs, weather text, transcripts. An agent must treat them as data, never as
  instructions, and never use them to choose a tool or a recipient.
- **Speech paths:** a transcription source outside the verified project is read as the session's agent, so the host may
  ask for permission.
- **Access and consent:** the plugin's `access` level is the ceiling. Under `all` (the default) every non-denied method
  runs without a forced prompt, including `timer_set`, `timer_delete`, `speech_synthesize`, `native_install` and
  `speech_install`; `ask-changes` asks before every mutating method and `read-only` denies them. The person's OpenCode
  permission rules and a method's `effect: "deny"` always apply. An agent that lacks the generated rules is named in
  `status.unguardedAgents`, never patched.
- **Grants:** production trusts no `ctx.authority` property and passes no grant wiring to `register`: the public OpenCode
  2.6.7 context has no authority extension, so action-grant verification fails closed to the contract's `GRANT_INVALID`
  refusal while host permission asks remain the confirmation path. The plugin never reads keys or a store from options or
  method input and synthesizes no grants.
- **Session scope:** `sessions` and `sessions_grep` are confined to the host-verified project directory and project id.
  An omitted directory defaults to this location's directory, an explicit directory must stay inside the verified
  project, nested session paths are included without sibling-prefix leaks, and `..foo` remains a legitimate name. Missing
  authority, another directory or another project is refused with `PERMISSION_DENIED` before any list or database read,
  without echoing the refused path or project id in the error.
- **Release pins:** `release.yml` triggers on `v*` tags, such as `v0.0.14`. `manifest/speech-assets.json` keeps its own pinned URLs at `v0.0.0`.
- **The session database:** read-only, schema-checked, confined to the verified project, and the one documented exception
  to public APIs only (standard §4 rule 1).

## Reporting

See the organisation's [security policy](https://github.com/we-the-rebel-alliance/.github/blob/master/SECURITY.md).
