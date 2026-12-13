import { expect, test } from "bun:test"
import { writeFile } from "node:fs/promises"
import { sandbox } from "./process"

test("offline JSON preserves publication time but text never presents expired quota as current", async () => {
  await using box = await sandbox()
  const observedAt = "2020-01-01T12:00:00.000Z"
  const snapshot = {
    version: "subquo.v1", writtenAt: "2020-01-01T12:00:01.000Z",
    accounts: [{ id: "sample", provider: "claude", observation: {
      status: "fresh", source: "provider", observedAt, validUntil: "2020-01-01T12:02:00.000Z",
      windows: [{ id: "weekly", scope: "all", percentLeft: 12, resetsAt: null }],
    } }],
  }
  await writeFile(box.file, JSON.stringify(snapshot))
  const json = await box.run(["read", "--json"])
  expect(json.exit).toBe(0)
  expect(json.err).toBe("")
  expect(JSON.parse(json.out)).toEqual(snapshot)
  const text = await box.run(["read"])
  expect(text.out).toContain("sample: stale")
  expect(text.out).toContain(observedAt)
  expect(text.out).toContain("12% left")
  expect(text.out).toContain("unknown")
})

test("missing and damaged snapshots fail without exposing rejected input", async () => {
  await using box = await sandbox()
  for (const data of [undefined, "{marker", '{"version":"marker"}']) {
    if (data) await writeFile(box.file, data)
    const result = await box.run(["read", "--json"])
    expect(result.exit).toBe(1)
    expect(result.out).toBe("")
    expect(result.err).not.toContain("marker")
    expect(result.err).toContain("snapshot")
  }
})
