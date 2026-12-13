// The one envelope on the real host (contract §19, decision 0053): the plugin's calls land in its own event spool, at
// the default path `register` writes, each event validating against the contract's catalogues. A read leaves
// `plugin.read@1`, and a non-read RPC call with no plan leaves `plugin.refused@1` and a chained `audit.record@1` with
// the code that refused it. Subjects are plain IDs, every call carries W3C `traceparent`, and a call's input is never
// captured.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import { isTraceparent, validateEvent, verifyAuditChain, type AuditRecord, type TelemetryEvent } from "@we-the-rebel-alliance/plugin-contract/telemetry"
import { cleanup, hostOf, packageCopy, root } from "../support/host.js"

afterAll(cleanup)

const packageRoot = packageCopy("package")
const directory = join(root, "project")
mkdirSync(directory, { recursive: true })
writeFileSync(join(directory, "opencode.json"), "{}")
const host = hostOf(join(packageRoot, "dist/index.js"), directory)

/** Every line the run appended, parsed, or every problem the catalogue finds. */
const lines = host.log.split("\n").filter(line => line.trim() !== "")
const events = lines.map(line => JSON.parse(line) as TelemetryEvent)

/** The events one call type left for one method. */
const eventsFor = (type: string, method: string) =>
  events.filter(event => event.type === type && event.data["method"] === method)

/** The value of one catalogued field. */
const field = (event: TelemetryEvent | undefined, name: string): unknown => event?.data[name]

describe("the one envelope on the real host", () => {
  test("every event the run appended is in the contract's catalogue", () => {
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      const checked = validateEvent(JSON.parse(line))
      expect(checked.ok, checked.ok ? "" : checked.problems.join("; ")).toBe(true)
    }
  })

  test("a read and a refused call each leave their event, traceparent, and chained audit record", () => {
    const read = eventsFor("plugin.read@1", "status")
    expect(read).toHaveLength(1)
    expect(field(read[0], "outcome")).toBe("ok")
    expect(read[0]?.source).toMatch(/^plugin:\/\/utilities\/(?!unknown$)[^/]+$/)
    expect(isTraceparent(read[0]?.traceparent)).toBe(true)

    expect(host.refusal).toBe("PLAN_INVALID")
    const refused = eventsFor("plugin.refused@1", "timer_set")
    expect(refused).toHaveLength(1)
    expect(field(refused[0], "outcome")).toBe("PLAN_INVALID")
    expect(field(refused[0], "allowed_by")).toBe("none")
    expect(field(refused[0], "method_class")).toBe("write")
    expect(isTraceparent(refused[0]?.traceparent)).toBe(true)

    const audits = events.filter(event => event.type === "audit.record@1").map(event => event.data as unknown as AuditRecord)
    expect(audits).toHaveLength(1)
    expect(audits[0]?.action).toBe("plugin.utilities.timer_set")
    expect(audits[0]?.outcome).toBe("failed")
    expect(audits[0]?.reason).toBe("PLAN_INVALID")
    expect(verifyAuditChain(audits).ok).toBe(true)
  })

  test("the envelope carries plain subject ids and no call's input", () => {
    expect(host.log).not.toContain(host.timer)
    for (const event of events) {
      expect(event.subjects?.agent).toBe("build")
      expect(event.subjects?.session).toBe(host.sessionID)
    }
  })
})
