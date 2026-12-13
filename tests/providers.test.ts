import { expect, test } from "bun:test"
import { claude } from "../src/providers/claude"
import { openCode } from "../src/providers/opencode"

const now = Date.parse("2030-01-01T00:00:00Z")
const reset = "2030-01-01T01:00:00.000Z"

test("Claude keeps shared and scoped limits distinct without inventing a reset", () => {
  const limits = [
    { kind: "session", percent: 60, resets_at: "2030-02-31T00:00:00Z" },
    { kind: "weekly_scoped", scope: { model: { display_name: "Sonnet" } }, percent: 100 },
  ]
  expect(claude({ limits, seven_day: { utilization: 88, resets_at: reset } }, now)).toEqual([
    { id: "five-hour", scope: "all", percentLeft: 40, resetsAt: null },
    { id: "sonnet-weekly", scope: "sonnet", percentLeft: 0, resetsAt: null },
    { id: "weekly", scope: "all", percentLeft: 12, resetsAt: reset },
  ])
})

test("a matching legacy Claude field is not a second limit, but disagreements and duplicate rows fail", () => {
  const session = { kind: "session", percent: 60, resets_at: reset }
  const limits = [session, { kind: "weekly_all", percent: 88 }]
  const mirror = { utilization: 60, resets_at: reset }
  expect(claude({ limits, five_hour: mirror }, now)).toEqual([
    { id: "five-hour", scope: "all", percentLeft: 40, resetsAt: reset },
    { id: "weekly", scope: "all", percentLeft: 12, resetsAt: null },
  ])
  expect(claude({ limits, five_hour: { ...mirror, utilization: 59 } }, now)).toBeUndefined()
  expect(claude({ limits, five_hour: { ...mirror, resets_at: null } }, now)).toBeUndefined()
  expect(claude({ limits: [...limits, session] }, now)).toBeUndefined()
})

test("an exhausted Claude bucket with no known family cannot hide behind 75% shared quota", () => {
  const shared = { five_hour: { utilization: 25 } }
  const exhausted = { utilization: 100 }
  for (const key of ["seven_day_marker", "five_hour_marker"]) {
    expect(claude({ ...shared, [key]: exhausted }, now)).toBeUndefined()
  }
  const model = { id: "sonnet", display_name: "Opus" }
  const limits = [{ kind: "weekly_scoped", scope: { model }, percent: 100 }]
  expect(claude({ ...shared, limits }, now)).toBeUndefined()
  expect(claude({ ...shared, seven_day_marker: null, metadata: exhausted }, now)).toEqual([
    { id: "five-hour", scope: "all", percentLeft: 75, resetsAt: null },
  ])
})

test("unknown Claude scopes and invalid percentages cannot leave just the usable sibling", () => {
  for (const limit of [
    { kind: "weekly_scoped", scope: { model: { id: "unknown" } }, percent: 100 },
    { kind: "session", percent: 101 }, { kind: "weekly_all", percent: -1 },
    { kind: "unknown", percent: 50 },
  ]) expect(claude({ limits: [limit], seven_day: { utilization: 0 } }, now)).toBeUndefined()
})

test("OpenCode cannot report spare quota for a blocked month or conflicting counters", () => {
  const meter = (percent: number, status = "ok") => ({ percent, status, resetsAt: reset })
  const usage = { rolling: meter(42), weekly: meter(18), monthly: meter(100, "rate-limited") }
  expect(openCode({ usage }, now)?.map(w => w.percentLeft)).toEqual([58, 82, 0])
  for (const monthly of [
    meter(42, "rate-limited"), meter(42, "unknown"),
    { ...meter(42), percentRemaining: 81 }, { ...meter(42), percentUsed: 0 },
    { ...meter(42), windowSeconds: 18000, cycleSeconds: 3600 },
  ]) expect(openCode({ usage: { ...usage, monthly } }, now)).toBeUndefined()
})

test("OpenCode keeps remaining quota as reported, subtracts usage and respects a rate-limited month", () => {
  const usage = {
    rollingUsage: { percentRemaining: 25, windowSeconds: 18000, resetInSec: 3600 },
    weekly: { percent: 88, resetAt: reset, resetInSec: 30 }, monthly: { status: "rate-limited" },
  }
  expect(openCode({ usage }, now)).toEqual([
    { id: "five-hour", scope: "all", percentLeft: 25, resetsAt: reset },
    { id: "weekly", scope: "all", percentLeft: 12, resetsAt: reset },
    { id: "monthly", scope: "all", percentLeft: 0, resetsAt: null },
  ])
  expect(openCode({ ...usage, weekly: { percentRemaining: 101 } }, now)).toBeUndefined()
  expect(openCode({ rolling: { percentUsed: 0 } }, now)?.[0].id).toBe("rolling")
})
