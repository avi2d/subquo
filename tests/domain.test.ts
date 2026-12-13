import { expect, test } from "bun:test"
import { at, decodeSnapshot, encodeSnapshot } from "../src/domain"

const observedAt = "2030-01-01T12:00:00.000Z"
const reset = "2030-01-01T12:01:00.000Z"
const weekly = { id: "weekly", scope: "all", percentLeft: 12, resetsAt: reset }
const five = { id: "five-hour", scope: "all", percentLeft: 40, resetsAt: null }
const reading = {
  status: "fresh", source: "provider", observedAt, validUntil: reset, windows: [five, weekly],
} as const
const account = { id: "sample", provider: "codex", observation: reading } as const
const snapshot = { version: "subquo.v1", writtenAt: observedAt, accounts: [account] } as const

test("the second window expires the whole reading at the reset, not one tick later", () => {
  const saved = decodeSnapshot(JSON.stringify(snapshot))!
  const obs = saved.accounts[0]!.observation
  expect(at(obs, Date.parse(reset) - 1)).toEqual(reading)
  expect(at(obs, Date.parse(reset))).toEqual({
    status: "stale", source: "provider", observedAt, windows: [five, weekly], code: null,
  })
  expect(at(obs, Date.parse(observedAt) - 1).status).toBe("stale")
  expect(saved).toEqual(snapshot)
})

test("a forged deadline, duplicate identity or impossible percentage cannot enter the file", () => {
  const invalid = [
    { ...snapshot, version: "subquo.v2" },
    { ...snapshot, accounts: [account, account] },
    { ...snapshot, writtenAt: reset },
    { ...snapshot, writtenAt: "2030-01-01T11:59:59.999Z" },
    { ...snapshot, accounts: [{ ...account, loginEndsInDays: 1 }] },
    ...[
      { windows: [] }, { windows: [weekly, weekly] },
      { windows: [{ ...weekly, percentLeft: -1 }] },
      { windows: [{ ...weekly, percentLeft: 101 }] },
      { validUntil: "2030-01-01T12:01:00.001Z" },
      { windows: [five], validUntil: "2030-01-01T12:02:00.001Z" },
    ].map(fields => ({ ...snapshot, accounts: [{ ...account, observation: { ...reading, ...fields } }] })),
  ]
  for (const bad of invalid) {
    expect(decodeSnapshot(JSON.stringify(bad))).toBeUndefined()
    expect(encodeSnapshot(bad)).toBeUndefined()
  }
})

test("extra fields never reach serialized output and invalid input is not echoed", () => {
  const extra = { ...snapshot, raw: "marker", accounts: [{ ...account, login: "marker" }] }
  expect(JSON.parse(encodeSnapshot(extra)!)).toEqual(snapshot)
  expect(decodeSnapshot(JSON.stringify(extra))).toEqual(snapshot)
  expect(decodeSnapshot("{marker")).toBeUndefined()
})
