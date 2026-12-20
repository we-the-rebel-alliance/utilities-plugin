# Installation

## What you need

- **OpenCode 2.6.4.** The plugin accepts `>=2.5.1 <2.7.0` and refuses another release with `HOST_UNTESTED`, unless
  `allowUntestedHost` is `true`.
- **A supported platform.** macOS on Apple silicon or Intel, or Linux on x86-64 or arm64 with glibc: the time and
  weather programs need glibc 2.34 or later, and the speech engine 2.39.
- **Room for the programs and, if you use speech, its files.** One speech engine and its four model files are about
  100 MB on macOS and 105 MB on Linux; all three engines and every model file are about 197 MB in the release.
- **An Open-Meteo commercial key only for commercial weather use.** The free tier needs no key and is for
  non-commercial use; see [the key](#the-weather-key).

## Install

```sh
opencode plugin add github:we-the-rebel-alliance/utilities-plugin#v0.0.12
```

`v0.0.10` is the latest release. Restart OpenCode so the plugin's setup runs. Nothing is built at install time: the
committed `dist/index.js` is the whole plugin.

## Install the programs

The time, date, holiday and timer methods need the `time-keep` program, and the weather methods need `weather-signal`.
Both are attached to the plugin's GitHub release and downloaded by `native_install`, which checks each file against the
size and SHA-256 that `manifest/native.json` pins and caches it for this release. Nothing downloads until it runs, and a
read with the files missing refuses `NATIVE_FILES_MISSING` and names the planning read and the commit.

Ask the agent to preview the download with `tools.utilities.plan_native_install`, then commit it with
`tools.utilities.native_install`. Then ask for `tools.utilities.diagnose`: it names each module, whether its program is
cached, the weather tier and the speech files, with one next step.

## Install the speech files

Speech needs a local engine and models, which the release does not carry. `speech_install` downloads them from the
plugin's release and checks every file against `manifest/speech-assets.json`; a speech call with the files missing
refuses `SPEECH_ASSETS_MISSING` and names the planning read and the commit.

Ask the agent to preview it with `tools.utilities.plan_speech_install`, then commit it with
`tools.utilities.speech_install`. An offline machine can pre-seed the files instead: point the `speech.assetsDir` option
at copies already on disk, and the same hashes are checked with no download. See [configuration](../configuration.md).

## The weather key

Weather works without a key on Open-Meteo's free tier, which is for non-commercial use and is rate-limited. Commercial
use needs an Open-Meteo API key, and the key is an OpenCode integration rather than a plugin option:

```sh
opencode auth login open-meteo
```

In OpenCode, `/connect` and **Open-Meteo** does the same. OpenCode holds the key, the plugin resolves it at call time and
passes it to `weather-signal` in its environment, and `diagnose` shows whether the key was accepted. A key that is
rejected is reported there and cleared once a call succeeds.

## Configuration

Options go in the plugin's entry in `opencode.json`, and every one is optional. [Configuration](../configuration.md)
lists them with their defaults and three full examples.

## Check the install

Ask the agent for `tools.utilities.status`. It names the plugin's version, the OpenCode host, the access level and the
one next step, and makes no call out. `tools.utilities.diagnose` is the detailed answer: module availability, the
weather tier, the speech files and the due timers.

## Uninstall

1. Run `opencode plugin remove github:we-the-rebel-alliance/utilities-plugin#v0.0.12`, or remove the entry from
   `opencode.json`, and restart OpenCode.
2. The plugin keeps no data of its own beyond what it caches: the verified programs and speech files under
   `$XDG_CACHE_HOME/utilities`, and the project's timers and default WAVs under `$XDG_DATA_HOME/utilities`. Delete those
   folders if you want the disk back.
3. If you added an Open-Meteo key for the plugin only, remove it with `opencode auth logout open-meteo`.

## Next

- [Quick start](quickstart.md): the first questions and the first timer.
- [Configuration](../configuration.md): every option and an example.
- [Troubleshooting](../guides/troubleshooting.md): when a call refuses.
