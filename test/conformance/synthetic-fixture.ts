/**
 * The programmatic synthetic Utilities fixture for plugin-contract conformance.
 *
 * Every value is synthetic and local: fixture timers, session rows, weather readings, a WAV output, native release
 * files and speech assets. Utilities declares no accounts, no MCP tools and no external provider state through HTTP
 * beyond its own GitHub release downloads. This fixture therefore declares `accounts: []` and keeps an immutable
 * reference of the exact positive inputs, expected local effects and complete read answers. Its immutable local state
 * is only a reference: the pinned plugin-contract v0.8.3 synthetic provider adapter has no local filesystem or child
 * process transport, and its string-only fetch response cannot carry verified binary gzip release bytes without
 * corrupting them. The fixture fetch adapter therefore serves only the text release manifest and refuses binary
 * release assets with UNAVAILABLE, changing no state and recording no effect. It never fabricates an install success.
 *
 * The direct packed-entry tests drive the real plugin callbacks through the repository's faithful public registration
 * harness with synthetic cache files, spawn trace and local release routing. They observe the real local state and
 * bytes and compare them with this reference. Pinned v0.8.3 generic T1 effect checks still require shared host support
 * for local filesystem and child-process effects, and this module does not claim those generic checks pass.
 */
import { createHash } from "node:crypto"
import { gzipSync } from "node:zlib"
import {
  syntheticProviderFixture,
  type SyntheticAsk,
  type SyntheticAskDecision,
  type SyntheticFetchRequest,
  type SyntheticFetchResponse,
  type SyntheticProviderContext,
  type SyntheticProviderFixture,
  type SyntheticProviderFixtureSpec,
} from "@we-the-rebel-alliance/plugin-contract/conformance"
import { manifest, version } from "../../src/manifest.js"

const plain = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

function freezeDeep<T>(value: T): T {
  if (typeof value !== "object" || value === null) return value
  for (const child of Object.values(value as Record<string, unknown>)) freezeDeep(child)
  return Object.freeze(value)
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
}

function invalid(what: string): never {
  throw new Error(`SYNTHETIC_FIXTURE_INVALID: ${what}. Next step: fix the createFixture factory or its spec.`)
}

const sha256 = (bytes: Buffer | string): string => createHash("sha256").update(bytes).digest("hex")

const PLUGIN = "utilities"
const RELEASE_PREFIX = "https://github.com/we-the-rebel-alliance/utilities-plugin/releases/download"
const TAG = `v${version}`
const NOW_ISO = "2026-12-06T12:00:00Z"
const NOW_MS = Date.parse(NOW_ISO)
const PLATFORMS = ["darwin-arm64", "darwin-x64", "linux-x64-gnu", "linux-arm64-gnu"] as const
const TARGET = process.platform === "linux" ? `linux-${process.arch}-gnu` : `${process.platform}-${process.arch}`

export const SYNTHETIC_PLUGIN = PLUGIN
export const SYNTHETIC_NOW = NOW_ISO
export const SYNTHETIC_NOW_MS = NOW_MS
export const SYNTHETIC_TARGET = TARGET
export const SYNTHETIC_TAG = TAG
export const SYNTHETIC_PROJECT_ID = "project-fixture"
export const SYNTHETIC_SESSION_ID = "ses_fixture_1"
export const SYNTHETIC_TIMER_NAME = "fixture-timer"
export const SYNTHETIC_EXISTING_TIMER_NAME = "fixture-existing"
export const SYNTHETIC_SPEECH_PATH = "fixture-out.wav"

function wavBuffer(seconds = 0.1): Buffer {
  const data = Math.round(16000 * seconds) * 2
  const bytes = Buffer.alloc(44 + data)
  bytes.write("RIFF")
  bytes.writeUInt32LE(bytes.length - 8, 4)
  bytes.write("WAVEfmt ", 8)
  bytes.writeUInt32LE(16, 16)
  bytes.writeUInt16LE(1, 20)
  bytes.writeUInt16LE(1, 22)
  bytes.writeUInt32LE(16000, 24)
  bytes.writeUInt32LE(32000, 28)
  bytes.writeUInt16LE(2, 32)
  bytes.writeUInt16LE(16, 34)
  bytes.write("data", 36)
  bytes.writeUInt32LE(data, 40)
  return bytes
}

const SYNTHETIC_WAV = wavBuffer(0.1)
export const SYNTHETIC_WAV_SHA256 = sha256(SYNTHETIC_WAV)
export const SYNTHETIC_SPEECH_OUTPUT = {
  bytes: SYNTHETIC_WAV.length,
  sha256: SYNTHETIC_WAV_SHA256,
  durationMs: 100,
  sampleRateHz: 16000,
  channels: 1,
  voice: "Luna",
} as const

const TIME_KEEP_SNAPSHOT = {
  timezone: "UTC",
  local_datetime: "2026-10-29T12:00:00+00:00",
  utc_datetime: "2026-10-29T12:00:00Z",
  display_datetime: "2026-10-29 12:00:00",
  utc_offset: "+00:00",
  utc_offset_seconds: 0,
  is_dst: false,
  abbreviation: "UTC",
  weekday: "Thursday",
  iso_week: 44,
  iso_year: 2026,
  day_of_year: 302,
  unix_epoch: 1_793_275_200,
} as const
const TIME_KEEP_SCRIPT = `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path')
const argv = process.argv.slice(2), cmd = argv.filter(x => !x.startsWith('--'))
const data = argv.find(x => x.startsWith('--data-dir='))?.slice(11)
const flag = name => argv.find(x => x.startsWith('--' + name + '='))?.slice(name.length + 3)
const out = value => process.stdout.write(JSON.stringify(value))
const fail = value => { process.stderr.write(JSON.stringify(value)); process.exitCode = 1 }
const file = path.join(data, 'timers.json')
const read = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : []
const write = list => fs.writeFileSync(file, JSON.stringify(list))
const now = ${JSON.stringify(NOW_ISO)}
const snap = tz => ({ ...${JSON.stringify(TIME_KEEP_SNAPSHOT)}, timezone: tz || 'UTC' })
if (cmd[0] === 'timer') {
  const action = cmd[1], name = cmd[2], list = read()
  if (action === 'set') {
    const deadline = cmd[3], tags = argv.filter(x => x.startsWith('--tag=')).map(x => x.slice(6))
    const description = flag('description')
    const item = { name, deadline_utc: deadline, original_deadline: deadline, timezone: 'UTC', ...(description === undefined ? {} : { description }), tags, created_at_utc: now, updated_at_utc: now, status: 'pending', overdue: false, remaining_seconds: 100, remaining: '100s' }
    const index = list.findIndex(x => x.name === name)
    if (index >= 0) list.splice(index, 1, item); else list.push(item)
    write(list); out(item)
  } else if (action === 'list') {
    const tag = flag('tag'), filtered = tag ? list.filter(x => x.tags.includes(tag)) : list
    out({ ...(tag ? { tag } : {}), count: filtered.length, timers: filtered })
  } else if (action === 'get') {
    const item = list.find(x => x.name === name)
    if (!item) fail({ error: { error_code: 'INVALID_PARAMS', message: 'timer not found: ' + name } }); else out(item)
  } else if (action === 'delete') {
    const index = list.findIndex(x => x.name === name)
    if (index < 0) fail({ error: { error_code: 'INVALID_PARAMS', message: 'timer not found: ' + name } })
    else { const [item] = list.splice(index, 1); write(list); out({ name, deleted: true, deleted_tags: item.tags.length }) }
  } else if (action === 'check') {
    out({ generated_at_utc: now, count: 0, timers: [] })
  } else fail({ error: { error_code: 'INVALID_PARAMS', message: 'unknown timer action' } })
} else if (cmd[0] === 'now') {
  out({ generated_at_utc: '2026-10-29T12:00:00Z', format: flag('format') || 'rfc3339', times: argv.filter(x => x.startsWith('--tz=')).map(x => snap(x.slice(5))) })
} else if (cmd[0] === 'tz' && cmd[1] === 'list') {
  const list = ['UTC', 'Europe/London'], region = flag('region')
  out({ ...(region ? { region } : {}), count: list.length, timezones: list })
} else if (cmd[0] === 'tz' && cmd[1] === 'info') {
  out({ timezone: cmd[2] || 'UTC', current: snap(cmd[2]), next_transition: null })
} else if (cmd[0] === 'convert') {
  out({ input_datetime: cmd[1], from_timezone: flag('from') || 'UTC', to_timezone: flag('to') || 'UTC', source: snap(flag('from') || 'UTC'), target: snap(flag('to') || 'UTC') })
} else if (cmd[0] === 'calendar') {
  out({ date: cmd[2] || '2026-10-29', weekday: 'Thursday', weekday_number_from_monday: 4, iso_week: 44, iso_year: 2026, day_of_year: 302, days_in_month: 31, leap_year: false, quarter: 4 })
} else if (cmd[0] === 'calc' && cmd[1] === 'diff') {
  out({ from: cmd[2], to: cmd[3], from_kind: 'date', to_kind: 'date', signed_seconds: 86400, signed_minutes: 1440, signed_hours: 24, signed_days: 1, signed_weeks: 0, direction: 1, absolute_seconds: 86400 })
} else if (cmd[0] === 'calc') {
  out({ input: cmd[2], input_kind: 'date', operation: cmd[1], amount: Number(cmd[3]), unit: cmd[4], result: cmd[2], result_kind: 'date', month_end_clamped: false })
} else if (cmd[0] === 'format') {
  out({ input: cmd[1], input_kind: 'date', output_format: flag('output-format') || 'rfc3339', formatted: cmd[1], timezone_present: false })
} else if (cmd[0] === 'holiday') {
  const country = flag('country') || 'GB', coverage = { source: 'synthetic', start_year: 2000, end_year: 2030, runtime_network: false }
  if (cmd[1] === 'check') out({ date: cmd[2], country_code: country, country, is_holiday: false, coverage })
  else out({ year: Number(cmd[2]), country_code: country, country, count: 0, holidays: [], coverage })
} else if (cmd[0] === 'biz' && cmd[1] === 'between') {
  out({ from: cmd[2], to: cmd[3], inclusive: true, direction: 1, calendar_days: 1, business_days: 1, mode: 'weekend_only', country_code: flag('country') || null, skip_holidays: argv.includes('--skip-holidays'), holidays_skipped: [], coverage: null })
} else if (cmd[0] === 'biz') {
  out({ input_date: cmd[2], business_date: cmd[2], direction: cmd[1], strict: true, days_moved: 1, mode: 'weekend_only', country_code: flag('country') || null, coverage: null })
} else fail({ error: { error_code: 'INVALID_PARAMS', message: 'unsupported synthetic command' } })
`

const WEATHER_PLACE = {
  id: null,
  name: "Synthetic",
  country: null,
  country_code: null,
  admin1: null,
  latitude: -33,
  longitude: 18,
  timezone: "Africa/Johannesburg",
  population: null,
} as const
const WEATHER_BASE = {
  source: "open-meteo",
  location: WEATHER_PLACE,
  fetched_at: "2026-10-29T12:00:00Z",
  cache: "miss",
  timezone: "Africa/Johannesburg",
} as const
const WEATHER_CURRENT = {
  ...WEATHER_BASE,
  current: {
    time: "2026-10-29T12:00",
    interval: 900,
    temperature_2m: 21,
    relative_humidity_2m: 50,
    apparent_temperature: 20,
    precipitation: 0,
    rain: 0,
    showers: 0,
    snowfall: 0,
    weather_code: 1,
    cloud_cover: 10,
    wind_speed_10m: 12,
    wind_gusts_10m: 20,
  },
} as const
const WEATHER_DAILY = {
  ...WEATHER_BASE,
  daily: {
    time: ["2026-10-29", "2026-10-30"],
    weather_code: [1, 2],
    temperature_2m_max: [22, 21],
    temperature_2m_min: [12, 11],
    apparent_temperature_max: [21, 20],
    apparent_temperature_min: [11, 10],
    precipitation_sum: [0, 1.2],
    precipitation_hours: [0, 1],
    precipitation_probability_max: [10, 30],
    wind_speed_10m_max: [15, 18],
    wind_gusts_10m_max: [25, 30],
    sunshine_duration: [3600, 1800],
    uv_index_max: [3, 2],
  },
} as const
const WEATHER_HOURLY = {
  ...WEATHER_BASE,
  hourly: {
    time: ["2026-10-29T12:00", "2026-10-29T13:00"],
    temperature_2m: [21, 20],
    apparent_temperature: [20, 19],
    precipitation_probability: [10, 15],
    precipitation: [0, 0.2],
    rain: [0, 0.2],
    weather_code: [1, 2],
    cloud_cover: [10, 20],
    wind_speed_10m: [12, 13],
    wind_gusts_10m: [20, 22],
    is_day: [1, 1],
  },
} as const
const WEATHER_SIGNAL_DAYS = [
  {
    date: "2026-10-29",
    temp_max_c: 22,
    temp_min_c: 12,
    apparent_temp_max_c: 21,
    apparent_temp_min_c: 11,
    precipitation_mm: 0,
    precip_probability_max_pct: 10,
    precipitation_hours: 0,
    wind_speed_max_kmh: 15,
    wind_gust_max_kmh: 25,
    sunshine_hours: 9,
    uv_index_max: 3,
    weather_code: 1,
    flags: {
      rain_likely: false,
      wet_day: false,
      heavy_rain: false,
      warm_day: false,
      hot_day: false,
      cold_day: false,
      windy_day: false,
      sunny_day: true,
      high_uv: false,
    },
  },
  {
    date: "2026-10-30",
    temp_max_c: 21,
    temp_min_c: 11,
    apparent_temp_max_c: 20,
    apparent_temp_min_c: 10,
    precipitation_mm: 1.2,
    precip_probability_max_pct: 30,
    precipitation_hours: 1,
    wind_speed_max_kmh: 18,
    wind_gust_max_kmh: 30,
    sunshine_hours: 4,
    uv_index_max: 2,
    weather_code: 2,
    flags: {
      rain_likely: false,
      wet_day: false,
      heavy_rain: false,
      warm_day: false,
      hot_day: false,
      cold_day: false,
      windy_day: false,
      sunny_day: false,
      high_uv: false,
    },
  },
] as const
const WEATHER_SIGNAL = { ...WEATHER_BASE, profile: "demand", days: WEATHER_SIGNAL_DAYS } as const
const WEATHER_SUMMARY = {
  ...WEATHER_SIGNAL,
  headline: "Synthetic outlook",
  total_days: 2,
  risk_days: 0,
  warm_days: 0,
  hot_days: 0,
  wet_days: 0,
  windy_days: 0,
  sunny_days: 1,
} as const

const WEATHER_SIGNAL_SCRIPT = `#!${process.execPath}
const argv = process.argv.slice(2), cmd = argv.filter(x => !x.startsWith('--'))
const out = value => process.stdout.write(JSON.stringify(value))
const place = ${JSON.stringify(WEATHER_PLACE)}
const base = ${JSON.stringify(WEATHER_BASE)}
if (cmd[0] === 'geocode') out([place])
else if (cmd[0] === 'current') out(${JSON.stringify(WEATHER_CURRENT)})
else if (cmd[0] === 'daily') out(${JSON.stringify(WEATHER_DAILY)})
else if (cmd[0] === 'hourly') out(${JSON.stringify(WEATHER_HOURLY)})
else if (cmd[0] === 'signal') out(${JSON.stringify(WEATHER_SIGNAL)})
else if (cmd[0] === 'summary') out(${JSON.stringify(WEATHER_SUMMARY)})
else { process.stderr.write(JSON.stringify({ error: 'unexpected synthetic weather command' })); process.exitCode = 1 }
`

const SPEECH_ENGINE_SCRIPT = `#!${process.execPath}
const fs = require('node:fs')
let input = ''
process.stdin.on('data', value => { input += value })
process.stdin.on('end', () => {
  const request = JSON.parse(input), payload = request.payload
  const reply = result => process.stdout.write(JSON.stringify({ protocolVersion: 1, requestId: request.requestId, ok: true, result }))
  if (request.operation === 'transcribe') {
    reply({ schema_version: 2, text: 'Fixture transcript.', language: 'en', model: 'tiny-q5_1', provider: 'synthetic', duration_secs: 0.1, backend_kind: 'asr', timestamps_reliable: true, cleanup_style: 'raw', segments: [{ start: 0, end: 0.1, text: 'Fixture transcript.', timestamp_source: 'native_model' }] })
    return
  }
  fs.writeFileSync(payload.outputPath, Buffer.from('${SYNTHETIC_WAV.toString("base64")}', 'base64'))
  reply({ outputPath: payload.outputPath, meta: { schema_version: 1, sample_rate_hz: 16000, channels: 1, backend_kind: 'synthetic', provider: 'synthetic', model: 'kitten', voice: payload.voice ?? 'Luna', language: 'en', duration_ms: 100, text_chars: payload.text.length, text_truncated: false, chunk_count: 1, synthesized_chars: payload.text.length } })
})
`

export const SYNTHETIC_PROGRAMS = Object.freeze({
  "time-keep": TIME_KEEP_SCRIPT,
  "weather-signal": WEATHER_SIGNAL_SCRIPT,
  engine: SPEECH_ENGINE_SCRIPT,
})

const gzCache = new Map<string, Buffer>()
function gzipText(text: string): Buffer {
  const cached = gzCache.get(text)
  if (cached !== undefined) return cached
  const bytes = gzipSync(Buffer.from(text, "utf8"), { level: 9 })
  gzCache.set(text, bytes)
  return bytes
}

function nativeAsset(module: "time-keep" | "weather-signal", platform: string) {
  const script = SYNTHETIC_PROGRAMS[module]
  const gz = gzipText(script)
  return {
    name: `${module}-${platform}.gz`,
    url: `${RELEASE_PREFIX}/${TAG}/${module}-${platform}.gz`,
    bytes: gz.length,
    sha256: sha256(gz),
    executable: {
      name: module,
      bytes: Buffer.byteLength(script),
      sha256: sha256(script),
    },
  }
}

const NATIVE_MODULES = Object.fromEntries(
  (["time-keep", "weather-signal"] as const).map((module) => [
    module,
    Object.fromEntries(PLATFORMS.map((platform) => [platform, nativeAsset(module, platform)])),
  ]),
)

export const SYNTHETIC_NATIVE_MANIFEST = Object.freeze({
  schema: 1 as const,
  plugin: PLUGIN,
  repository: "we-the-rebel-alliance/utilities-plugin",
  tag: TAG,
  built: { commit: "0".repeat(40), run: 0, workflow: "native" },
  modules: NATIVE_MODULES,
})

const SPEECH_MODEL_NAMES = {
  "tiny-q5_1": "ggml-tiny-q5_1.bin",
  "kitten-model": "kitten_tts_nano_v0_8.onnx",
  "kitten-voices": "kitten_tts_nano_v0_8-voices.npz",
  "kitten-config": "kitten_tts_nano_v0_8-config.json",
} as const
const SPEECH_TAG = "v0.0.0"
const speechContents: Record<string, Buffer> = {
  engine: Buffer.from(SPEECH_ENGINE_SCRIPT, "utf8"),
  "tiny-q5_1": Buffer.from("synthetic:tiny-q5_1", "utf8"),
  "kitten-model": Buffer.from("synthetic:kitten-model", "utf8"),
  "kitten-voices": Buffer.from("synthetic:kitten-voices", "utf8"),
  "kitten-config": Buffer.from("synthetic:kitten-config", "utf8"),
}
const speechAsset = (role: keyof typeof speechContents, name: string) => {
  const content = speechContents[role]!
  return {
    name,
    url: `${RELEASE_PREFIX}/${SPEECH_TAG}/${name}`,
    sha256: sha256(content),
    bytes: content.length,
  }
}
export const SYNTHETIC_SPEECH_MANIFEST = Object.freeze({
  engines: Object.fromEntries(PLATFORMS.map((platform) => [platform, speechAsset("engine", `utilities-speech-${platform}`)])),
  models: {
    "tiny-q5_1": speechAsset("tiny-q5_1", SPEECH_MODEL_NAMES["tiny-q5_1"]),
    "kitten-model": speechAsset("kitten-model", SPEECH_MODEL_NAMES["kitten-model"]),
    "kitten-voices": speechAsset("kitten-voices", SPEECH_MODEL_NAMES["kitten-voices"]),
    "kitten-config": speechAsset("kitten-config", SPEECH_MODEL_NAMES["kitten-config"]),
  },
})

const SPEECH_ROLES = ["engine", "tiny-q5_1", "kitten-model", "kitten-voices", "kitten-config"] as const
type SpeechRole = (typeof SPEECH_ROLES)[number]

function speechEntry(role: SpeechRole) {
  const asset = role === "engine" ? SYNTHETIC_SPEECH_MANIFEST.engines[TARGET]! : SYNTHETIC_SPEECH_MANIFEST.models[role]
  return { role, asset, content: speechContents[role]!, mode: role === "engine" ? 0o700 : 0o600 }
}

function speechCache(role: SpeechRole) {
  const entry = speechEntry(role)
  return {
    [`${entry.asset.sha256}/${entry.asset.name}`]: {
      bytes: entry.content.length,
      sha256: entry.asset.sha256,
      mode: entry.mode,
    },
  }
}

/** The native release bytes written to a disposable local release directory. */
export function syntheticNativeRelease() {
  const manifest = clone(SYNTHETIC_NATIVE_MANIFEST) as Record<string, unknown>
  const files = new Map<string, { readonly name: string; readonly content: Buffer }>()
  files.set(`${TAG}/native.json`, { name: "native.json", content: Buffer.from(JSON.stringify(manifest), "utf8") })
  for (const module of ["time-keep", "weather-signal"] as const) {
    const asset = NATIVE_MODULES[module][TARGET as (typeof PLATFORMS)[number]] ?? nativeAsset(module, TARGET)
    files.set(`${TAG}/${asset.name}`, { name: asset.name, content: gzipText(SYNTHETIC_PROGRAMS[module]) })
  }
  return { manifest, files }
}

/** The synthetic speech assets for this platform, in the order installs inspect them. */
export function syntheticSpeechAssets() {
  return SPEECH_ROLES.map((role) => {
    const entry = speechEntry(role)
    return {
      role,
      name: entry.asset.name,
      url: entry.asset.url,
      sha256: entry.asset.sha256,
      bytes: entry.asset.bytes,
      mode: entry.mode,
      content: Buffer.from(entry.content),
    }
  })
}

/** The speech manifest shipped in the test package copy and its release files. */
export function syntheticSpeechRelease() {
  const manifest = clone(SYNTHETIC_SPEECH_MANIFEST) as Record<string, unknown>
  const files = new Map<string, { readonly name: string; readonly content: Buffer }>()
  for (const role of SPEECH_ROLES) {
    const entry = speechEntry(role)
    files.set(`${SPEECH_TAG}/${entry.asset.name}`, { name: entry.asset.name, content: entry.content })
  }
  return { manifest, files }
}

export const SYNTHETIC_RELEASE_URLS = Object.freeze({
  nativeManifest: `${RELEASE_PREFIX}/${TAG}/native.json`,
  nativeFiles: Object.fromEntries(
    (["time-keep", "weather-signal"] as const).map((module) => [module, `${RELEASE_PREFIX}/${TAG}/${module}-${TARGET}.gz`]),
  ),
  speechFiles: Object.fromEntries(SPEECH_ROLES.map((role) => [role, speechEntry(role).asset.url])),
})

const EXISTING_TIMER = {
  name: SYNTHETIC_EXISTING_TIMER_NAME,
  deadline_utc: "2027-01-01T00:00:00Z",
  original_deadline: "2027-01-01T00:00:00Z",
  timezone: "UTC",
  tags: ["fixture"],
  created_at_utc: NOW_ISO,
  updated_at_utc: NOW_ISO,
  status: "pending",
  overdue: false,
  remaining_seconds: 100,
  remaining: "100s",
} as const
const SET_TIMER = {
  name: SYNTHETIC_TIMER_NAME,
  deadline_utc: "2027-01-01T00:00:00Z",
  original_deadline: "2027-01-01T00:00:00Z",
  timezone: "UTC",
  description: "Fixture timer",
  tags: ["fixture"],
  created_at_utc: NOW_ISO,
  updated_at_utc: NOW_ISO,
  status: "pending",
  overdue: false,
  remaining_seconds: 100,
  remaining: "100s",
} as const

export const SYNTHETIC_TIMERS = Object.freeze({
  existing: EXISTING_TIMER,
  created: SET_TIMER,
})

const SESSION_ROWS = [
  {
    id: "ses_fixture_1",
    title: "Fixture session one",
    project: SYNTHETIC_PROJECT_ID,
    agent: "build",
    model: "synthetic/fixture-model",
    outcome: "succeeded",
    cost: 0.0123,
    tokens: { input: 100, output: 40, reasoning: 5, cache: { read: 10, write: 2 } },
    created: NOW_MS - 300_000,
    updated: NOW_MS - 120_000,
    directory: "fixture-project",
  },
  {
    id: "ses_fixture_2",
    title: "Fixture session two",
    parent: "ses_fixture_1",
    project: SYNTHETIC_PROJECT_ID,
    agent: "build",
    model: "synthetic/fixture-model",
    outcome: "succeeded",
    cost: 0.0456,
    tokens: { input: 200, output: 80, reasoning: 10, cache: { read: 20, write: 4 } },
    created: NOW_MS - 240_000,
    updated: NOW_MS - 60_000,
    directory: "fixture-project",
  },
] as const

export const SYNTHETIC_SESSIONS = Object.freeze({
  owner: Object.freeze({ project: SYNTHETIC_PROJECT_ID, directory: "fixture-project" }),
  rows: SESSION_ROWS,
})

const NATIVE_CACHE_AFTER = {
  [`native/${TAG}/native.json`]: {
    bytes: Buffer.byteLength(`${JSON.stringify(SYNTHETIC_NATIVE_MANIFEST)}\n`),
    sha256: sha256(`${JSON.stringify(SYNTHETIC_NATIVE_MANIFEST)}\n`),
    mode: 0o600,
  },
  [`native/${TAG}/time-keep/${TARGET}/time-keep`]: {
    bytes: Buffer.byteLength(SYNTHETIC_PROGRAMS["time-keep"]),
    sha256: sha256(SYNTHETIC_PROGRAMS["time-keep"]),
    mode: 0o755,
  },
  [`native/${TAG}/weather-signal/${TARGET}/weather-signal`]: {
    bytes: Buffer.byteLength(SYNTHETIC_PROGRAMS["weather-signal"]),
    sha256: sha256(SYNTHETIC_PROGRAMS["weather-signal"]),
    mode: 0o755,
  },
} as const

const SPEECH_CACHE_AFTER = Object.assign({}, ...SPEECH_ROLES.map((role) => speechCache(role))) as Record<
  string,
  { readonly bytes: number; readonly sha256: string; readonly mode: number }
>

const FIXTURE_STATE = {
  timers: { [SYNTHETIC_EXISTING_TIMER_NAME]: EXISTING_TIMER },
  sessions: SYNTHETIC_SESSIONS,
  weather: {
    geocode: [WEATHER_PLACE],
    current: WEATHER_CURRENT,
    daily: WEATHER_DAILY,
    hourly: WEATHER_HOURLY,
    demand_signal: WEATHER_SIGNAL,
    summary: WEATHER_SUMMARY,
  },
  speechFiles: {
    "fixture-input.wav": {
      bytes: SYNTHETIC_WAV.length,
      sha256: SYNTHETIC_WAV_SHA256,
      durationMs: 100,
      sampleRateHz: 16000,
      channels: 1,
    },
  },
  cache: { native: {}, speech: {} },
} as const

const FIXTURE_INPUTS = {
  status: {},
  diagnose: {},
  sessions: { window: { from: "2026-12-06T00:00:00Z", to: "2026-12-07T00:00:00Z" }, limit: 10 },
  sessions_grep: { text: "fixture", from: "2026-12-06T00:00:00Z", to: "2026-12-07T00:00:00Z", limit: 5 },
  sessions_snapshot: {},
  time_now: { timezones: ["UTC"], format: "rfc3339" },
  time_zones: { region: "Europe" },
  time_zone_info: { timezone: "Europe/London" },
  time_convert: { datetime: "2026-10-29T12:00:00Z", from_timezone: "UTC", to_timezone: "Europe/London" },
  time_calendar: { date: "2026-10-29" },
  time_add: { date: "2026-10-29", operation: "add", amount: 1, unit: "days" },
  time_between: { from: "2026-10-29", to: "2026-10-30" },
  time_format: { input: "2026-10-29T12:00:00Z", output_format: "rfc3339" },
  time_holidays: { mode: "check", date: "2026-10-29", country: "GB", region: "England" },
  time_business_days: { mode: "between", from: "2026-10-29", to: "2026-10-30", country: "GB", region: "England" },
  timer_get: { name: SYNTHETIC_EXISTING_TIMER_NAME },
  timer_list: { tag: "fixture", offset: 0, limit: 20 },
  timer_check: { offset: 0, limit: 20 },
  timers_snapshot: {},
  weather_geocode: { query: "Synthetic", country: "ZA", count: 2 },
  weather_current: { location: "Synthetic", country: "ZA" },
  weather_daily: { location: "Synthetic", country: "ZA", days: 2 },
  weather_hourly: { location: "Synthetic", country: "ZA", hours: 2 },
  weather_demand_signal: { location: "Synthetic", country: "ZA", days: 2 },
  weather_summary: { location: "Synthetic", country: "ZA", days: 2 },
  weather_snapshot: { location: "Synthetic" },
  speech_transcribe: { path: "fixture-input.wav", language: "en" },
  plan_timer_set: {
    name: SYNTHETIC_TIMER_NAME,
    deadline: "2027-01-01T00:00:00Z",
    description: "Fixture timer",
    tags: ["fixture"],
    replace: false,
  },
  plan_timer_delete: { name: SYNTHETIC_EXISTING_TIMER_NAME },
  plan_speech_synthesize: { text: "Fixture speech.", voice: "Luna", path: SYNTHETIC_SPEECH_PATH },
  plan_native_install: {},
  plan_speech_install: {},
} as const

const FIXTURE_EXPECTED_EFFECTS = {
  timer_set: {
    operation: "time-keep.timer.set",
    account: "default",
    target: SYNTHETIC_TIMER_NAME,
    state: {
      path: ["timers"],
      identity: { name: SYNTHETIC_TIMER_NAME },
      before: undefined,
      after: SET_TIMER,
    },
  },
  timer_delete: {
    operation: "time-keep.timer.delete",
    account: "default",
    target: SYNTHETIC_EXISTING_TIMER_NAME,
    state: {
      path: ["timers"],
      identity: { name: SYNTHETIC_EXISTING_TIMER_NAME },
      before: EXISTING_TIMER,
      after: undefined,
    },
  },
  speech_synthesize: {
    operation: "utilities-speech.synthesize",
    account: "default",
    target: SYNTHETIC_SPEECH_PATH,
    state: {
      path: ["speechFiles", SYNTHETIC_SPEECH_PATH],
      before: undefined,
      after: SYNTHETIC_SPEECH_OUTPUT,
    },
  },
  native_install: {
    operation: "native.cache.install",
    account: "default",
    target: "native",
    state: {
      path: ["cache", "native"],
      before: {},
      after: NATIVE_CACHE_AFTER,
    },
  },
  speech_install: {
    operation: "speech.cache.install",
    account: "default",
    target: "speech",
    state: {
      path: ["cache", "speech"],
      before: {},
      after: SPEECH_CACHE_AFTER,
    },
  },
} as const

const ATTRIBUTION = "Weather data by Open-Meteo.com (CC BY 4.0)"
const CURRENT_UNITS = {
  temperature_2m: "°C",
  apparent_temperature: "°C",
  relative_humidity_2m: "%",
  precipitation: "mm",
  rain: "mm",
  showers: "mm",
  snowfall: "cm",
  cloud_cover: "%",
  wind_speed_10m: "km/h",
  wind_gusts_10m: "km/h",
  weather_code: "WMO code",
} as const
const DAILY_UNITS = {
  weather_code: "WMO code",
  temperature_2m_max: "°C",
  temperature_2m_min: "°C",
  apparent_temperature_max: "°C",
  apparent_temperature_min: "°C",
  precipitation_sum: "mm",
  precipitation_hours: "h",
  precipitation_probability_max: "%",
  wind_speed_10m_max: "km/h",
  wind_gusts_10m_max: "km/h",
  sunshine_duration: "s",
  uv_index_max: "index",
} as const
const HOURLY_UNITS = {
  temperature_2m: "°C",
  apparent_temperature: "°C",
  precipitation_probability: "%",
  precipitation: "mm",
  rain: "mm",
  weather_code: "WMO code",
  cloud_cover: "%",
  wind_speed_10m: "km/h",
  wind_gusts_10m: "km/h",
  is_day: "boolean 0/1",
} as const

const FIXTURE_ANSWERS = {
  weather: {
    weather_geocode: { locations: [WEATHER_PLACE], attribution: ATTRIBUTION },
    weather_current: { ...WEATHER_CURRENT, units: CURRENT_UNITS, attribution: ATTRIBUTION },
    weather_daily: { ...WEATHER_DAILY, units: DAILY_UNITS, attribution: ATTRIBUTION },
    weather_hourly: { ...WEATHER_HOURLY, units: HOURLY_UNITS, attribution: ATTRIBUTION },
    weather_demand_signal: { ...WEATHER_SIGNAL, attribution: ATTRIBUTION },
    weather_summary: { ...WEATHER_SUMMARY, attribution: ATTRIBUTION },
  },
  plans: {
    plan_timer_set: {
      method: "timer_set",
      output: clone(FIXTURE_INPUTS.plan_timer_set),
      changes: [`Create timer ${SYNTHETIC_TIMER_NAME}`],
      trust: "untrusted",
    },
    plan_timer_delete: {
      method: "timer_delete",
      output: { name: SYNTHETIC_EXISTING_TIMER_NAME },
      changes: [`Permanently delete timer ${SYNTHETIC_EXISTING_TIMER_NAME}; this cannot be undone`],
      trust: "untrusted",
    },
    plan_speech_synthesize: {
      method: "speech_synthesize",
      output: clone(FIXTURE_INPUTS.plan_speech_synthesize),
      changes: [`Write ${SYNTHETIC_SPEECH_PATH}`],
      trust: "untrusted",
    },
    plan_native_install: {
      method: "native_install",
      output: { platform: TARGET, modules: ["time-keep", "weather-signal"] },
      changes: ["Download time-keep and weather-signal for this platform"],
      trust: "untrusted",
    },
    plan_speech_install: {
      method: "speech_install",
      output: {
        platform: TARGET,
        assets: SPEECH_ROLES.map((role) => ({
          role,
          name: speechEntry(role).asset.name,
          state: "missing",
        })),
      },
      changes: ["Download the speech engine and its models for this platform"],
      trust: "untrusted",
    },
  },
} as const

/**
 * The immutable reference captured before any factory is invoked: plugin identity, complete synthetic state, every
 * positive planning or read input, the exact local mutation expectations and the complete static read/plan answers.
 */
export const FIXTURE_REFERENCE = freezeDeep({
  plugin: PLUGIN,
  accounts: [],
  state: FIXTURE_STATE,
  inputs: FIXTURE_INPUTS,
  expectedEffects: FIXTURE_EXPECTED_EFFECTS,
  answers: FIXTURE_ANSWERS,
}) as {
  readonly plugin: string
  readonly accounts: readonly unknown[]
  readonly state: Record<string, unknown>
  readonly inputs: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly expectedEffects: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  readonly answers: Readonly<Record<string, unknown>>
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype", "toJSON"])
const RESERVED_OPTIONS = new Set(["access", "accounts", "allowUntestedHost", "execution"])
const ASK_PROBES = new Set(["normal", "refusal", "approval", "repeat", "uncertain"])

export type UtilitiesFixtureMcpStatus =
  | { readonly status: "connected" }
  | { readonly status: "pending" }
  | { readonly status: "disabled" }
  | { readonly status: "failed"; readonly error: string }
  | { readonly status: "needs_auth"; readonly error: string }

/** Newer-kit controls kept compatible with the pinned factory, passed only when the caller supplies them. */
export interface UtilitiesFixtureControls {
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly mcpStatus?: Readonly<Record<string, UtilitiesFixtureMcpStatus>> | undefined
}

export type UtilitiesFixtureFactory = (spec: SyntheticProviderFixtureSpec) => SyntheticProviderFixture

interface ExtendedUtilitiesFixtureSpec extends SyntheticProviderFixtureSpec {
  readonly options?: Readonly<Record<string, unknown>> | undefined
  readonly mcpStatus?: Readonly<Record<string, UtilitiesFixtureMcpStatus>> | undefined
}

function checkOptions(value: unknown, where: string): void {
  if (!plain(value)) invalid(`${where} must be an object`)
  for (const [key, item] of Object.entries(value)) {
    if (RESERVED_OPTIONS.has(key)) invalid(`${where}.${key} is reserved and cannot be supplied by the fixture`)
    if (FORBIDDEN_KEYS.has(key)) invalid(`${where}.${key} is a forbidden key`)
    if (plain(item)) checkOptions(item, `${where}.${key}`)
    if (Array.isArray(item)) for (const entry of item) if (plain(entry)) checkOptions(entry, `${where}.${key}`)
  }
}

function checkControls(controls: unknown): UtilitiesFixtureControls {
  if (!plain(controls)) invalid("the fixture controls must be an object")
  for (const key of Object.keys(controls)) {
    if (key !== "options" && key !== "mcpStatus") invalid(`controls has unknown field ${key}`)
  }
  if (controls["options"] !== undefined) checkOptions(controls["options"], "options")
  const mcpStatus = controls["mcpStatus"]
  if (mcpStatus !== undefined) {
    if (!plain(mcpStatus)) invalid("mcpStatus must be a map")
    for (const [name, status] of Object.entries(mcpStatus)) {
      if (FORBIDDEN_KEYS.has(name)) invalid(`mcpStatus.${name} is a forbidden key`)
      if (!plain(status)) invalid(`mcpStatus.${name} must be an object`)
      for (const key of Object.keys(status)) {
        if (FORBIDDEN_KEYS.has(key)) invalid(`mcpStatus.${name}.${key} is a forbidden key`)
        if (key !== "status" && key !== "error") invalid(`mcpStatus.${name} carries an unexpected field`)
      }
      const kind = status["status"]
      if (kind !== "connected" && kind !== "pending" && kind !== "disabled" && kind !== "failed" && kind !== "needs_auth") {
        invalid(`mcpStatus.${name}.status is invalid`)
      }
      if (kind === "failed" || kind === "needs_auth") {
        if (typeof status["error"] !== "string" || status["error"].trim() === "") invalid(`mcpStatus.${name}.error is required`)
        if (Object.keys(status).length !== 2) invalid(`mcpStatus.${name} must carry only status and error`)
      } else if (Object.keys(status).length !== 1) {
        invalid(`mcpStatus.${name} must carry only status`)
      }
    }
  }
  return controls as UtilitiesFixtureControls
}

const actionResources = new Map<string, readonly string[]>()
for (const [method, item] of Object.entries(manifest.methods)) {
  const operations = item.operations ?? []
  const resources = operations.length === 0 ? ["default:*"] : operations.map((operation) => `default:${operation}`)
  actionResources.set(`${PLUGIN}.${method}`, Object.freeze(resources))
}

/**
 * Deterministic fake person's answer to a Utilities permission ask: refusal denies, every other declared probe
 * approves. Foreign actions, wrong resources or extra fields are refused rather than silently approved.
 */
export function utilitiesAnswerAsk(ask: SyntheticAsk): SyntheticAskDecision {
  if (!plain(ask)) throw new Error("INPUT_INVALID: a permission ask must be an object.")
  for (const key of Object.keys(ask)) {
    if (key !== "action" && key !== "resources" && key !== "probe") {
      throw new Error(`INPUT_INVALID: a Utilities permission ask does not accept field ${key}.`)
    }
  }
  const action = ask["action"]
  if (typeof action !== "string") throw new Error("INPUT_INVALID: a permission ask needs an action.")
  const expected = actionResources.get(action)
  if (expected === undefined) throw new Error(`INPUT_INVALID: the utilities fixture does not answer ${action}.`)
  const resources = ask["resources"]
  if (!Array.isArray(resources) || resources.some((resource) => typeof resource !== "string" || resource.trim() === "")) {
    throw new Error("INPUT_INVALID: a permission ask must list non-empty string resources.")
  }
  if (canonical(resources) !== canonical(expected)) {
    throw new Error(`INPUT_INVALID: ${action} must ask for resources ${JSON.stringify(expected)}.`)
  }
  const probe = ask["probe"]
  if (typeof probe !== "string" || !ASK_PROBES.has(probe)) {
    throw new Error(`INPUT_INVALID: the utilities fixture has no ask probe ${JSON.stringify(probe)}.`)
  }
  return probe === "refusal" ? "deny" : "approve"
}

const ALLOWED_RELEASE_URLS = new Set<string>([
  SYNTHETIC_RELEASE_URLS.nativeManifest,
  ...Object.values(SYNTHETIC_RELEASE_URLS.nativeFiles),
  ...Object.values(SYNTHETIC_RELEASE_URLS.speechFiles),
])

/**
 * Fail-closed synthetic fetch adapter. It validates every field before any work. The native release manifest is text
 * and answers exact JSON; binary gzip assets and speech assets are refused with UNAVAILABLE because the pinned
 * string-only fetch response cannot carry their bytes without corrupting them. No state or effect is changed.
 */
export function utilitiesFixtureFetch(request: SyntheticFetchRequest, context: SyntheticProviderContext): SyntheticFetchResponse {
  if (!plain(request)) invalid("the fetch request must be an object")
  const allowed = new Set(["url", "method", "headers", "body", "json", "account"])
  for (const key of Object.keys(request)) {
    if (!allowed.has(key)) invalid(`the fetch request has unknown field ${key}`)
  }
  const url = request["url"]
  if (typeof url !== "string" || url.trim() === "") invalid("the fetch request needs a non-empty url")
  const method = request["method"]
  if (typeof method !== "string" || method !== "GET") throw new Error(`INPUT_INVALID: the utilities fixture allows only GET, not ${String(method)}.`)
  const body = request["body"]
  if (body !== undefined && body !== null && body !== "") throw new Error("INPUT_INVALID: a GET fetch request carries no body.")
  const json = request["json"]
  if (json !== undefined && json !== null) throw new Error("INPUT_INVALID: a GET fetch request carries no JSON payload.")
  if (request["account"] !== undefined) throw new Error("INPUT_INVALID: utilities has no accounts, so a fetch request names no account.")
  const headers = request["headers"]
  if (!plain(headers)) invalid("the fetch request headers must be an object")
  for (const [name, value] of Object.entries(headers)) {
    if (FORBIDDEN_KEYS.has(name) || typeof value !== "string") invalid(`the fetch request header ${name} is invalid`)
  }
  if (!ALLOWED_RELEASE_URLS.has(url)) throw new Error(`INPUT_INVALID: the utilities fixture has no local release route for GET ${url}.`)
  if (!plain(context) || !plain(context["state"]) || typeof context["recordEffect"] !== "function") invalid("the fetch adapter needs a fixture context")
  if (context["account"] !== undefined) throw new Error("INPUT_INVALID: utilities has no accounts, so a fetch call names no account.")
  if (url !== SYNTHETIC_RELEASE_URLS.nativeManifest) {
    throw new Error(
      "UNAVAILABLE: the pinned string-only synthetic fetch adapter cannot carry verified binary release bytes without corrupting them. Next step: use the local packed-entry host proof with local release files.",
    )
  }
  return {
    status: 200,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(SYNTHETIC_NATIVE_MANIFEST),
  }
}

function checkPublicValue(value: unknown, where: string, seen = new WeakSet<object>()): void {
  if (typeof value !== "object" || value === null) return
  if (seen.has(value)) invalid(`${where} repeats an object reference`)
  seen.add(value)
  if (!Object.isFrozen(value)) invalid(`${where} is not frozen`)
  if (Object.getOwnPropertySymbols(value).length > 0) invalid(`${where} has a hidden symbol field`)
  if (Array.isArray(value)) {
    const names = Object.getOwnPropertyNames(value)
    if (names.length !== value.length + 1 || !names.includes("length")) invalid(`${where} has an unexpected own field`)
    for (let index = 0; index < value.length; index += 1) {
      const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
      if (descriptor === undefined || !("value" in descriptor)) invalid(`${where}[${index}] is not a data property`)
      if (descriptor.writable !== false || descriptor.configurable !== false || descriptor.enumerable !== true) {
        invalid(`${where}[${index}] must be a non-writable, non-configurable enumerable own data property`)
      }
      checkPublicValue(descriptor.value, `${where}[${index}]`, seen)
    }
    return
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) invalid(`${where} is not a plain object`)
  for (const key of Object.getOwnPropertyNames(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !("value" in descriptor)) invalid(`${where}.${key} is not a data property`)
    if (descriptor.writable !== false || descriptor.configurable !== false || descriptor.enumerable !== true) {
      invalid(`${where}.${key} must be a non-writable, non-configurable enumerable own data property`)
    }
    checkPublicValue(descriptor.value, `${where}.${key}`, seen)
  }
}

function checkDataDescriptors(value: object, where: string): void {
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key === "symbol") invalid(`${where} has a hidden symbol field`)
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !("value" in descriptor)) invalid(`${where}.${key} is not a data property`)
    if (descriptor.writable !== false || descriptor.configurable !== false || descriptor.enumerable !== true) {
      invalid(`${where}.${key} must be a non-writable, non-configurable enumerable own data property`)
    }
  }
}

function assertExactValue(actual: unknown, expected: unknown, where: string): void {
  if (actual === undefined || expected === undefined) {
    if (!Object.is(actual, expected)) invalid(`${where} changed`)
    return
  }
  if (actual === null || expected === null || typeof actual !== "object" || typeof expected !== "object") {
    if (!Object.is(actual, expected)) invalid(`${where} changed`)
    return
  }
  if (Array.isArray(actual) || Array.isArray(expected)) {
    if (!Array.isArray(actual) || !Array.isArray(expected) || actual.length !== expected.length) invalid(`${where} changed`)
    for (let index = 0; index < (expected as readonly unknown[]).length; index += 1) {
      assertExactValue((actual as readonly unknown[])[index], (expected as readonly unknown[])[index], `${where}[${index}]`)
    }
    return
  }
  const actualKeys = Object.getOwnPropertyNames(actual).sort()
  const expectedKeys = Object.getOwnPropertyNames(expected).sort()
  if (actualKeys.length !== expectedKeys.length || actualKeys.some((key, index) => key !== expectedKeys[index])) {
    invalid(`${where} has a different own field set`)
  }
  for (const key of expectedKeys) {
    assertExactValue(
      (actual as Record<string, unknown>)[key],
      (expected as Record<string, unknown>)[key],
      `${where}.${key}`,
    )
  }
}

function checkSpecIntact(
  spec: Record<string, unknown>,
  reference: Readonly<Record<string, unknown>>,
  controls: UtilitiesFixtureControls,
): void {
  const expectedKeys = [
    "plugin",
    "accounts",
    "state",
    "inputs",
    "expectedEffects",
    "answerAsk",
    "fetch",
    ...(controls.options === undefined ? [] : ["options"]),
    ...(controls.mcpStatus === undefined ? [] : ["mcpStatus"]),
  ].sort()
  if (canonical(Object.keys(spec).sort()) !== canonical(expectedKeys)) invalid("the factory changed the supplied spec fields")
  if (spec["answerAsk"] !== utilitiesAnswerAsk) invalid("the factory replaced the supplied answerAsk callback")
  if (spec["fetch"] !== utilitiesFixtureFetch) invalid("the factory replaced the supplied fetch callback")
  for (const field of ["plugin", "accounts", "state", "inputs", "expectedEffects"] as const) {
    assertExactValue(spec[field], reference[field], `supplied spec ${field}`)
  }
  if (controls.options !== undefined) assertExactValue(spec["options"], controls.options, "supplied spec options")
  if (controls.mcpStatus !== undefined) assertExactValue(spec["mcpStatus"], controls.mcpStatus, "supplied spec mcpStatus")
}

function checkFactoryResult(
  reference: Readonly<Record<string, unknown>>,
  fixture: SyntheticProviderFixture,
  controls: UtilitiesFixtureControls,
): void {
  if (fixture === null || typeof fixture !== "object" || Array.isArray(fixture)) {
    invalid("the factory did not return a synthetic provider fixture")
  }
  const record = fixture as unknown as Record<string, unknown>
  const baseKeys = ["kind", "plugin", "accounts", "state", "inputs", "expectedEffects"]
  const ownNames = Object.getOwnPropertyNames(record)
  const allowed = new Set([...baseKeys, "options", "mcpStatus"])
  if (Object.getOwnPropertySymbols(record).length > 0) invalid("the factory returned a hidden symbol field")
  const unknown = ownNames.filter((name) => !allowed.has(name))
  if (unknown.length > 0) invalid(`the factory returned an unexpected own field ${unknown.join(", ")}`)
  for (const name of baseKeys) if (!Object.hasOwn(record, name)) invalid(`the factory omitted the own field ${name}`)
  if (!Object.isFrozen(record)) invalid("the fixture root is not frozen")
  const prototype = Object.getPrototypeOf(record)
  if (prototype !== Object.prototype && prototype !== null) invalid("the fixture is not a plain object")
  checkDataDescriptors(record, "fixture")
  for (const name of ownNames) checkPublicValue(record[name], `fixture.${name}`)
  if (record["kind"] !== "synthetic-provider-fixture") invalid("the factory did not return a synthetic provider fixture")
  if (record["plugin"] !== reference["plugin"]) {
    invalid(`the factory returned plugin ${JSON.stringify(record["plugin"])} instead of ${JSON.stringify(reference["plugin"])}`)
  }
  for (const field of ["accounts", "state", "inputs", "expectedEffects"] as const) {
    assertExactValue(record[field], reference[field], `fixture ${field}`)
  }
  const expectedOptions = controls.options === undefined ? {} : controls.options
  const expectedMcpStatus = controls.mcpStatus === undefined ? {} : controls.mcpStatus
  if (Object.hasOwn(record, "options")) assertExactValue(record["options"], expectedOptions, "fixture options")
  if (Object.hasOwn(record, "mcpStatus")) assertExactValue(record["mcpStatus"], expectedMcpStatus, "fixture mcpStatus")
}

/**
 * Build the trusted fixture through the supplied public factory. Pass the same syntheticProviderFixture import to this
 * function and to runConformance so both share one trusted identity. Newer-kit options and mcpStatus are opt-in.
 */
export function createFixture(options?: UtilitiesFixtureControls): SyntheticProviderFixture
export function createFixture(factory?: UtilitiesFixtureFactory, controls?: UtilitiesFixtureControls): SyntheticProviderFixture
export function createFixture(
  factoryOrControls: UtilitiesFixtureFactory | UtilitiesFixtureControls = syntheticProviderFixture as unknown as UtilitiesFixtureFactory,
  maybeControls: UtilitiesFixtureControls = {},
): SyntheticProviderFixture {
  const factory = typeof factoryOrControls === "function" ? factoryOrControls : (syntheticProviderFixture as unknown as UtilitiesFixtureFactory)
  const controls = checkControls(typeof factoryOrControls === "function" ? maybeControls : factoryOrControls)
  if (typeof factory !== "function") invalid("the fixture factory must be a function")
  // Capture an independent immutable reference before invoking the factory. The spec receives separate clones, so an
  // in-place mutation of the supplied state or inputs cannot also move the reference it is compared with.
  const reference = freezeDeep({
    plugin: FIXTURE_REFERENCE.plugin,
    accounts: clone(FIXTURE_REFERENCE.accounts),
    state: clone(FIXTURE_REFERENCE.state),
    inputs: clone(FIXTURE_REFERENCE.inputs),
    expectedEffects: clone(FIXTURE_REFERENCE.expectedEffects),
  }) as Readonly<Record<string, unknown>>
  const spec: ExtendedUtilitiesFixtureSpec = {
    plugin: reference["plugin"] as string,
    accounts: clone(FIXTURE_REFERENCE.accounts) as SyntheticProviderFixtureSpec["accounts"],
    state: clone(FIXTURE_REFERENCE.state),
    inputs: clone(FIXTURE_REFERENCE.inputs) as SyntheticProviderFixtureSpec["inputs"],
    expectedEffects: clone(FIXTURE_REFERENCE.expectedEffects) as unknown as SyntheticProviderFixtureSpec["expectedEffects"],
    answerAsk: utilitiesAnswerAsk,
    fetch: utilitiesFixtureFetch,
    ...(controls.options === undefined ? {} : { options: clone(controls.options) }),
    ...(controls.mcpStatus === undefined ? {} : { mcpStatus: clone(controls.mcpStatus) }),
  }
  const fixture = factory(spec)
  checkSpecIntact(spec as unknown as Record<string, unknown>, reference, controls)
  checkFactoryResult(reference, fixture, controls)
  return fixture
}

export const utilitiesSyntheticFixture: SyntheticProviderFixture = createFixture()
