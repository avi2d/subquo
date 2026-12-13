import { expect, test } from "bun:test"
import { Effect, Fiber } from "effect"
import { TestClock } from "effect/testing"
import { collect, type Job } from "../src/collection"

test("seventeen hanging accounts use at most eight slots and never start a third five-second batch", async () => {
  const program = Effect.gen(function*() {
    let count = 0
    const jobs: Job[] = Array.from({ length: 17 }, (_, n) => ({
      id: "sample-" + n, provider: "codex",
      read: Effect.suspend(() => {
        count++
        return Effect.never
      }),
    }))
    const fiber = yield* collect(jobs, 9500).pipe(Effect.forkChild)
    yield* TestClock.adjust(4999)
    expect(count).toBe(8)
    yield* TestClock.adjust(1)
    expect(count).toBe(16)
    yield* TestClock.adjust(4500)
    const snapshot = yield* Fiber.join(fiber)
    expect(count).toBe(16)
    expect(snapshot.accounts).toHaveLength(17)
    for (const { observation } of snapshot.accounts) {
      expect(observation).toEqual({ status: "unavailable", code: "timeout" })
    }
  })
  await Effect.runPromise(program.pipe(Effect.provide(TestClock.layer())))
})

test("a broken account does not discard a weekly-only peer or fabricate five-hour capacity", async () => {
  const weekly = { id: "weekly", scope: "all", percentLeft: 12, resetsAt: null }
  const jobs: Job[] = [
    { id: "broken", provider: "codex", read: Effect.die("marker") },
    { id: "measured", provider: "claude", read: Effect.succeed({
      result: { observedAt: "2030-01-01T00:00:00.000Z", windows: [weekly] },
      loginEnd: Date.parse("2030-01-07T01:00:00Z"),
    }) },
  ]
  const snapshot = await Effect.runPromise(TestClock.setTime(Date.parse("2030-01-01T00:00:00Z")).pipe(
    Effect.andThen(collect(jobs, 9500)), Effect.provide(TestClock.layer()),
  ))
  expect(snapshot.accounts[0]?.observation).toEqual({ status: "unavailable", code: "auth_unverified" })
  expect(snapshot.accounts[1]).toMatchObject({
    loginEndsInDays: 7, observation: {
      status: "fresh", validUntil: "2030-01-01T00:02:00.000Z",
      windows: [weekly, { id: "five-hour", scope: "all", status: "not_returned", percentLeft: null, resetsAt: null }],
    },
  })
})
