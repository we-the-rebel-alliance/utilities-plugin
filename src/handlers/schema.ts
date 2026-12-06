import * as z from "zod"
import type { JsonSchema } from "@we-the-rebel-alliance/plugin-contract/manifest"

/**
 * A zod schema as the JSON Schema the register checks with. `io: "input"` keeps a defaulted field optional, so the
 * provider applies its default when it parses; `io: "output"` marks it required, as the handler's answer always has it.
 *
 * `pattern` and `format` are dropped as schema keywords: OpenCode 2.4.1 disables JSON Schema patterns unless a schema
 * is trusted, so the register's own checks and the provider's zod parse are what enforce them. A property NAMED
 * `format` or `pattern` is not a keyword: names inside `properties`, `patternProperties`, `$defs` and `definitions`
 * stay. Descriptions stay.
 */
function convert(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const raw = z.toJSONSchema(schema, { io, unrepresentable: "any", target: "draft-2020-12" }) as Record<string, unknown>
  const cleaned = strip(raw)
  // A discriminated union has no top-level `type`; the register requires an object schema, and both branches are objects.
  return (cleaned["type"] === undefined && (cleaned["oneOf"] !== undefined || cleaned["anyOf"] !== undefined)
    ? { ...cleaned, type: "object" }
    : cleaned) as JsonSchema
}

const DROPPED = new Set(["$schema", "$comment", "pattern", "format"])
/** Keys whose value is a map of user-chosen names, not schema keywords: a property called `format` must survive. */
const NAMED_MAPS = new Set(["properties", "patternProperties", "$defs", "definitions"])

function strip(value: unknown): Record<string, unknown> {
  if (Array.isArray(value)) return value.map(strip) as unknown as Record<string, unknown>
  if (value === null || typeof value !== "object") return value as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [key, held] of Object.entries(value)) {
    if (DROPPED.has(key)) continue
    if (key === "default" && typeof held === "object" && held !== null) { out[key] = held; continue }
    if (NAMED_MAPS.has(key) && held !== null && typeof held === "object" && !Array.isArray(held)) {
      // A map of names: keep every name, and strip only the schema keywords inside each value.
      const names: Record<string, unknown> = {}
      for (const [name, schema] of Object.entries(held)) names[name] = strip(schema)
      out[key] = names
      continue
    }
    out[key] = strip(held)
  }
  return out
}

/** The handler's input schema: the method's own fields, without `account` (the plugin has no accounts). */
export const inputJson = (schema: z.ZodType): JsonSchema => convert(schema, "input")
/** The handler's answer schema. */
export const outputJson = (schema: z.ZodType): JsonSchema => convert(schema, "output")
/** No input fields: a closed empty object, as the register requires for every method. */
export const NO_INPUT: JsonSchema = { type: "object", properties: {}, additionalProperties: false }

/** A property's title: its description's first sentence, or its name in words when it has none. */
function titleOf(name: string, schema: Record<string, unknown>): string {
  const description = typeof schema["description"] === "string" ? schema["description"].trim() : ""
  const first = description.split(/(?<=[.!?])\s/u)[0]?.replace(/[.!?]$/u, "").trim() ?? ""
  if (first !== "" && first.length <= 72) return first
  const words = name.replace(/[_-]+/gu, " ").trim()
  return words.charAt(0).toUpperCase() + words.slice(1)
}

/** The schema keys that hold another schema, so a title reaches every property at any depth. */
const NESTED = new Set(["items", "prefixItems", "contains", "additionalProperties", "propertyNames", "not", "if", "then", "else", "oneOf", "anyOf", "allOf", "$defs", "definitions", "dependentSchemas"])

/** Add a title to every property a caller supplies, as an action's input schema must. */
export function withTitles(schema: JsonSchema): JsonSchema {
  const walk = (value: unknown, propertyName?: string): unknown => {
    if (Array.isArray(value)) return value.map(item => walk(item))
    if (value === null || typeof value !== "object") return value
    const node = { ...(value as Record<string, unknown>) }
    if (propertyName !== undefined && typeof node["title"] !== "string") node["title"] = titleOf(propertyName, node)
    const properties = node["properties"]
    if (properties !== null && typeof properties === "object" && !Array.isArray(properties)) {
      const titled: Record<string, unknown> = {}
      for (const [name, held] of Object.entries(properties as Record<string, unknown>)) titled[name] = walk(held, name)
      node["properties"] = titled
    }
    for (const key of NESTED) {
      if (key === "additionalProperties" && typeof node[key] === "boolean") continue
      if (Object.hasOwn(node, key)) node[key] = walk(node[key])
    }
    return node
  }
  return walk(schema) as JsonSchema
}

/** An action's input schema: every property titled, so a consumer can preview and commit it without guessing. */
export const actionInput = (schema: z.ZodType): JsonSchema => withTitles(inputJson(schema))
