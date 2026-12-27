# Configuration

Utilities' options live in the plugin's entry in the `plugins` list of `opencode.json` (or `opencode.jsonc`). Every
option is optional, and the defaults are the narrowest that work for a fresh install. Installation needs no account and
presents no provider sign-in; the OpenCode `open-meteo` integration is optional and holds a commercial
weather key; without one, weather uses the public free tier.

<!-- generated:configuration -->
| Option | Type | Default | Description |
|---|---|---|---|
| `access` | `all` \| `ask-changes` \| `read-only` | `"all"` | How much the plugin's methods may do: reads always run; timer_set runs under all, asks under ask-changes, and is off under read-only. Delete, export and admin methods always ask, even under all, and are off under read-only. |
| `modules` | object | `{"time":true,"weather":true,"speech":true}` | Turn a module off; its methods refuse with DISABLED and its programs are never inspected. |
| `stateRoot` | string | none | Where timers and default speech files are kept. Default: $XDG_DATA_HOME/utilities. |
| `speech` | object | none | Speech file options. |
| `sessionsDatabasePath` | string | none | OpenCode's SQLite database, opened read-only by sessions_grep. Default: $XDG_DATA_HOME/opencode/opencode.db. |
<!-- /generated:configuration -->

## Examples

Every module on, changes asked for:

```json
{
  "plugins": [
    { "package": "github:we-the-rebel-alliance/utilities-plugin#v0.0.0-beta.1", "options": { "access": "ask-changes" } }
  ]
}
```

Reads only, with time and weather on and speech off, and timers under a chosen folder:

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/utilities-plugin#v0.0.0-beta.1",
      "options": {
        "access": "read-only",
        "modules": { "speech": false },
        "stateRoot": "/home/me/.local/share/utilities"
      }
    }
  ]
}
```

A folder of pre-seeded speech files, so nothing is ever downloaded:

```json
{
  "plugins": [
    {
      "package": "github:we-the-rebel-alliance/utilities-plugin#v0.0.0-beta.1",
      "options": { "speech": { "assetsDir": "/srv/utilities-speech" } }
    }
  ]
}
```

With `speech.assetsDir` set, `speech_install` refuses rather than downloading, and a missing file is reported by
`diagnose` with the file's name.

## Notes

- `stateRoot` holds this project's timers (`projects/<hash>/timers`) and the default synthesised WAVs
  (`speech/<hash>/`). It must be private (mode 700); a wider one is refused with `STATE_NOT_PRIVATE` before any state is
  created. `$XDG_DATA_HOME/utilities` when unset.
- The cache (`$XDG_CACHE_HOME/utilities`) holds the verified programs, the speech files and Open-Meteo's
  response cache. It is not an option.
- `sessionsDatabasePath` is OpenCode's own database, opened read-only by `sessions_grep`. An unknown schema is refused
  cleanly; the plugin never writes it.
