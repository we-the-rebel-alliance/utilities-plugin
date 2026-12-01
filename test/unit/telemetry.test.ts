// The one envelope on the real host (contract §19, principle 1.4): the plugin's calls land in its own event log, at the
// default path `register` writes, each event validating against the contract's catalogue. A read leaves `plugin.read`,
// and a non-read RPC call with no grant leaves `plugin.refused` with the code that refused it. Ids are pseudonymous and
// a call's input is never captured.
import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { afterAll, describe, expect, test } from "vitest"
import { validateEvent, type TelemetryEvent } from "@we-the-rebel-alliance/plugin-contract/telemetry"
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
  events.filter(event => event.type === type && event.data["method"]?.value === method)

/** The value of one catalogued field. */
const field = (event: TelemetryEvent | undefined, name: string): unknown => event?.data[name]?.value

describe("the one envelope on the real host", () => {
  test("every event the run appended is in the contract's catalogue", () => {
    expect(lines.length).toBeGreaterThan(0)
    for (const line of lines) {
      const checked = validateEvent(JSON.parse(line))
      expect(checked.ok, checked.ok ? "" : checked.problems.join("; ")).toBe(true)
    }
  })

  test("a read and a refused call each leave their event, and the refusal carries its code", () => {
    const read = eventsFor("plugin.read.v1", "status")
    expect(read).toHaveLength(1)
    expect(field(read[0], "outcome")).toBe("ok")
    expect(read[0]?.source).toMatch(/^plugin:\/\/utilities\/[^/]+\/[^/]+$/)

    expect(host.refusal).toBe("PERMISSION_DENIED")
    const refused = eventsFor("plugin.refused.v1", "timer_set")
    expect(refused).toHaveLength(1)
    expect(field(refused[0], "outcome")).toBe("PERMISSION_DENIED")
    expect(field(refused[0], "allowed_by")).toBe("none")
    expect(field(refused[0], "method_class")).toBe("write")
  })

  test("the envelope carries no raw id and no call's input", () => {
    expect(host.log).not.toContain(host.sessionID)
    expect(host.log).not.toContain(host.timer)
    for (const event of events) {
      expect(event.subject, event.type).toMatch(/^(?:agent=agent_[A-Za-z0-9_-]+;)?session=session_[A-Za-z0-9_-]+$/)
    }
  })
})
