import { expect, test } from "bun:test"
import { codex } from "../src/providers/codex"

const now = Date.parse("2030-01-01T12:00:00Z")
const limit = { used_percent: 25, reset_at: "2030-02-31T12:00:00Z" }
const shared = { rate_limit: { primary_window: limit } }
const first = { id: "five-hour", scope: "all", percentLeft: 75, resetsAt: null }

test("an impossible calendar day never rolls into March or erases a measured percent", () => {
  expect(codex(shared, now)).toEqual([first])
  for (const [absolute, expected] of [
    ["2030-02-29T01:00:00Z", "2030-01-01T12:01:00.000Z"],
    ["2032-02-29T01:00:00+01:00", "2032-02-29T00:00:00.000Z"],
    [1_893_456_000, "2030-01-01T00:00:00.000Z"],
    [1_893_456_000_000, "2030-01-01T00:00:00.000Z"],
  ] as const) {
    const primary_window = { ...limit, reset_at: absolute, reset_after_seconds: 60 }
    expect(codex({ rate_limit: { primary_window } }, now)?.[0]?.resetsAt).toBe(expected)
  }
})

test("an unrecognized exhausted limit cannot disappear behind 75% shared quota or invent an all scope", () => {
  for (const limit_name of [undefined, "all", "synthetic_vendor_marker", "!!!", 5]) {
    const item = { limit_name, rate_limit: { primary_window: { used_percent: 100 } } }
    expect(codex({ ...shared, additional_rate_limits: [item] }, now)).toBeUndefined()
  }
})

test("a weekly primary window is not a five-hour limit and review quota stays separate", () => {
  const weekly = { primary_window: { used_percent: 88, limit_window_seconds: 604800 } }
  const spark = { metered_feature: "spark", rate_limit: { secondary_window: { used_percent: 100 } } }
  expect(codex({ rate_limit: weekly, code_review_rate_limit: weekly, additional_rate_limits: [spark] }, now)).toEqual([
    { id: "weekly", scope: "all", percentLeft: 12, resetsAt: null },
    { id: "review-weekly", scope: "code-review", percentLeft: 12, resetsAt: null },
    { id: "model-spark-7d", scope: "spark", percentLeft: 0, resetsAt: null },
  ])
  expect(codex({ rate_limit: { ...weekly, secondary_window: weekly.primary_window } }, now)).toBeUndefined()
})
