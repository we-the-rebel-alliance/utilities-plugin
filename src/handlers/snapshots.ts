import type { MethodHandler } from "@we-the-rebel-alliance/plugin-contract/register"
import * as z from "zod"
import { fail, parse } from "../domain/common.js"
import type { Provider } from "../provider/index.js"
import { timeOutputs } from "../provider/modules/time/contracts.js"
import { weatherInputs, weatherOutputs } from "../provider/modules/weather/contracts.js"
import { guard } from "./refusal.js"
import { inputJson, NO_INPUT, outputJson } from "./schema.js"
import { TEXTS } from "./texts.js"

/**
 * The three snapshot reads that back the declared `sources`: a table of this project's timers, a table of this
 * project's past sessions, and a record of the current weather for a place. Each answers the contract's snapshot shape
 * `{ asOf, data, trust: "untrusted" }` and stays inside the source's 64 KiB `maxBytes`.
 */
const SNAPSHOT_MAX_BYTES = 65_536
const MAX_TABLE_ROWS = 500
const CELL_TEXT_LIMIT = 1000

const textCell = z.union([z.string().max(4096), z.number().finite(), z.boolean(), z.null()])
const tableData = z.strictObject({
  columns: z.array(z.strictObject({ key: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/), label: z.string().max(40) })).min(1).max(32),
  rows: z.array(z.record(z.string(), textCell)).max(MAX_TABLE_ROWS),
  asOf: z.string().optional(),
  truncated: z.boolean().optional(),
  rowCount: z.number().int().nonnegative().optional(),
  notice: z.string().max(300).optional(),
})
const recordData = z.strictObject({
  title: z.string().max(120),
  fields: z.array(z.strictObject({ label: z.string().max(60), value: z.string().max(400) })).min(1).max(24),
})
const snapshotAnswer = <T extends z.ZodType>(data: T) => z.strictObject({
  asOf: z.string(),
  data,
  trust: z.literal("untrusted"),
})

type Cell = z.infer<typeof textCell>
type TableColumn = { readonly key: string; readonly label: string }

/** A one-line cell: control whitespace folded to spaces and cut to the table's text budget. */
function cell(value: unknown): Cell {
  if (value === null || value === undefined) return null
  if (typeof value === "number") return Number.isFinite(value) ? value : null
  if (typeof value === "boolean") return value
  if (typeof value === "string") {
    const folded = value.replace(/\s+/gu, " ").trim()
    return folded.length > CELL_TEXT_LIMIT ? `${folded.slice(0, CELL_TEXT_LIMIT - 3)}...` : folded
  }
  return null
}

/** A text field cut to a bounded length without splitting a surrogate pair. */
function clip(value: string, max: number): string {
  if (value.length <= max) return value
  return `${value.slice(0, max - 3)}...`
}

/** A table snapshot bounded by rows and by the source's whole-answer byte budget. */
function tableSnapshot(
  columns: readonly TableColumn[],
  rows: readonly Record<string, Cell>[],
  asOf: string,
  truncated: boolean,
  notice?: string,
): z.infer<typeof tableData> {
  const all = rows.slice(0, MAX_TABLE_ROWS)
  let cut = truncated || rows.length > MAX_TABLE_ROWS
  const data = (kept: readonly Record<string, Cell>[]) => ({
    columns: columns.map(column => ({ ...column })),
    rows: [...kept],
    asOf,
    rowCount: kept.length,
    truncated: cut,
    ...(notice === undefined ? {} : { notice }),
  })
  const kept: Record<string, Cell>[] = []
  for (const row of all) {
    kept.push(row)
    if (Buffer.byteLength(JSON.stringify({ asOf, data: data(kept), trust: "untrusted" }), "utf8") > SNAPSHOT_MAX_BYTES) {
      kept.pop()
      cut = true
      break
    }
  }
  return data(kept)
}

const TIMER_COLUMNS: readonly TableColumn[] = [
  { key: "name", label: "Name" },
  { key: "deadline_utc", label: "Deadline (UTC)" },
  { key: "original_deadline", label: "Original deadline" },
  { key: "timezone", label: "Time zone" },
  { key: "status", label: "Status" },
  { key: "overdue", label: "Overdue" },
  { key: "remaining", label: "Remaining" },
  { key: "tags", label: "Tags" },
  { key: "description", label: "Description" },
  { key: "created_at_utc", label: "Created (UTC)" },
  { key: "updated_at_utc", label: "Updated (UTC)" },
]

const SESSION_COLUMNS: readonly TableColumn[] = [
  { key: "id", label: "Session ID" },
  { key: "title", label: "Title" },
  { key: "parent", label: "Parent" },
  { key: "project", label: "Project" },
  { key: "agent", label: "Agent" },
  { key: "model", label: "Model" },
  { key: "outcome", label: "Outcome" },
  { key: "cost", label: "Cost (USD)" },
  { key: "tokens_input", label: "Input tokens" },
  { key: "tokens_output", label: "Output tokens" },
  { key: "tokens_reasoning", label: "Reasoning tokens" },
  { key: "tokens_cache_read", label: "Cache read tokens" },
  { key: "tokens_cache_write", label: "Cache write tokens" },
  { key: "created", label: "Created (epoch ms)" },
  { key: "updated", label: "Updated (epoch ms)" },
  { key: "archived", label: "Archived" },
  { key: "directory", label: "Directory" },
]

/** `timers_snapshot`: a table of this project's timers, newest due first as the timer store lists them. */
export function timersSnapshot(provider: Provider, now: () => number = Date.now): MethodHandler {
  return {
    description: TEXTS.timers_snapshot,
    input: NO_INPUT,
    output: outputJson(snapshotAnswer(tableData)),
    run: guard(async (_input, call) => {
      const timers: z.infer<typeof timeOutputs.timer_list>["timers"] = []
      let offset = 0
      let more = false
      for (let page = 0; page < 5; page++) {
        const answer = parse(timeOutputs.timer_list, await provider.invoke("timer_list", { offset, limit: 100 }, call.signal), "CONTRACT_MISMATCH")
        timers.push(...answer.timers)
        if (answer.nextOffset === null) {
          more = false
          break
        }
        offset = answer.nextOffset
        more = true
        if (timers.length >= MAX_TABLE_ROWS) break
      }
      const asOf = new Date(now()).toISOString()
      const rows = timers.map(timer => ({
        name: cell(timer.name),
        deadline_utc: cell(timer.deadline_utc),
        original_deadline: cell(timer.original_deadline),
        timezone: cell(timer.timezone),
        status: cell(timer.status),
        overdue: cell(timer.overdue),
        remaining: cell(timer.remaining),
        tags: cell(timer.tags.join(", ")),
        description: cell(timer.description),
        created_at_utc: cell(timer.created_at_utc),
        updated_at_utc: cell(timer.updated_at_utc),
      }))
      const data = tableSnapshot(TIMER_COLUMNS, rows, asOf, more)
      return { asOf, data, trust: "untrusted" as const }
    }),
  }
}

/** `sessions_snapshot`: a table of this project's recent sessions, from the same read-only session stopgap. */
export function sessionsSnapshot(provider: Provider, now: () => number = Date.now): MethodHandler {
  return {
    description: TEXTS.sessions_snapshot,
    input: NO_INPUT,
    output: outputJson(snapshotAnswer(tableData)),
    run: guard(async () => {
      const answer = await provider.sessions({ limit: 100 })
      const asOf = new Date(now()).toISOString()
      const rows = answer.rows.map(row => ({
        id: cell(row.id),
        title: cell(row.title),
        parent: cell(row.parent),
        project: cell(row.project),
        agent: cell(row.agent),
        model: cell(row.model),
        outcome: cell(row.outcome),
        cost: cell(row.cost),
        tokens_input: cell(row.tokens?.input),
        tokens_output: cell(row.tokens?.output),
        tokens_reasoning: cell(row.tokens?.reasoning),
        tokens_cache_read: cell(row.tokens?.cache.read),
        tokens_cache_write: cell(row.tokens?.cache.write),
        created: cell(row.created),
        updated: cell(row.updated),
        archived: cell(row.archived),
        directory: cell(row.directory),
      }))
      const notice = answer.more ? `Rows are capped; totals cover the whole window: ${answer.totals.sessions} sessions, $${answer.totals.cost} cost.` : undefined
      const data = tableSnapshot(SESSION_COLUMNS, rows, asOf, answer.more, notice === undefined ? undefined : clip(notice, 300))
      return { asOf, data, trust: "untrusted" as const }
    }),
  }
}

const weatherSnapshotInput = weatherInputs.current.extend({
  scope: z.strictObject({ location: z.string().min(1).max(256) }).optional(),
})

/** `weather_snapshot`: the current weather for a place as a record snapshot, with the Open-Meteo attribution. */
export function weatherSnapshot(provider: Provider, clock: () => number = Date.now): MethodHandler {
  return {
    description: TEXTS.weather_snapshot,
    input: inputJson(weatherSnapshotInput),
    output: outputJson(snapshotAnswer(recordData)),
    run: guard(async (input, call) => {
      const { scope, ...request } = parse(weatherSnapshotInput, input, "INPUT_INVALID")
      if (scope !== undefined && scope.location !== request.location) {
        fail("PERMISSION_DENIED", { message: "The weather location differs from the selected place.", hint: "Read the location in scope.location." })
      }
      const weather = parse(weatherOutputs.current, await provider.invoke("weather_current", request, call.signal), "CONTRACT_MISMATCH")
      const asOf = Number.isFinite(Date.parse(weather.fetched_at)) ? weather.fetched_at : new Date(clock()).toISOString()
      const current = weather.current as unknown as Readonly<Record<string, unknown>>
      const reading = (key: string): number | null => {
        const value = current[key]
        return typeof value === "number" && Number.isFinite(value) ? value : null
      }
      const measured = (key: string) => {
        const value = reading(key)
        const unit = weather.units[key]
        return value === null ? "unavailable" : `${value}${unit === undefined ? "" : ` ${unit}`}`
      }
      const place = [weather.location.name, weather.location.admin1, weather.location.country_code].filter(part => part !== null && part !== "").join(", ")
      const fields: { label: string; value: string }[] = [
        { label: "Place", value: clip(place, 400) },
        { label: "Coordinates", value: `${weather.location.latitude}, ${weather.location.longitude}` },
        { label: "Time zone", value: clip(weather.timezone, 400) },
        { label: "Observed", value: clip(typeof current["time"] === "string" ? current["time"] : "unavailable", 400) },
        { label: "WMO code", value: reading("weather_code") === null ? "unavailable" : String(reading("weather_code")) },
        { label: "Temperature", value: measured("temperature_2m") },
        { label: "Feels like", value: measured("apparent_temperature") },
        { label: "Humidity", value: measured("relative_humidity_2m") },
        { label: "Precipitation", value: measured("precipitation") },
        { label: "Rain", value: measured("rain") },
        { label: "Cloud cover", value: measured("cloud_cover") },
        { label: "Wind", value: measured("wind_speed_10m") },
        { label: "Wind gusts", value: measured("wind_gusts_10m") },
        { label: "Source", value: clip(weather.source, 400) },
        { label: "Cache", value: clip(weather.cache, 400) },
        { label: "Attribution", value: clip(weather.attribution, 400) },
      ]
      const title = clip(`Weather in ${weather.location.name}`, 120)
      return { asOf, data: { title, fields }, trust: "untrusted" as const }
    }),
  }
}
