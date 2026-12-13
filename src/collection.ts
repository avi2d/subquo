import { Clock, Effect } from "effect"
import { absent, at, deadline, type Account, type Failure, type Limits, type Observation, type Snapshot, type Windows } from "./domain"

export type Measurement = { observedAt: string; windows: Limits }
export type Reading = { result: Failure | Measurement; loginEnd?: number | null }
export type Job = Pick<Account, "id" | "provider"> & { read: Effect.Effect<Reading> }

function observation(provider: Job["provider"], result: Reading["result"], now: number): Observation {
  if (typeof result === "string") return { status: "unavailable", code: result }
  if (Date.parse(result.observedAt) > now) return { status: "unavailable", code: "auth_unverified" }
  const include = provider !== "opencode-go" && !result.windows.some(w => w.id === "five-hour")
  const windows: Windows = include ? [...result.windows, absent] : result.windows
  const measured = { windows, observedAt: result.observedAt }
  const validUntil = new Date(deadline(measured)).toISOString()
  return at({ ...measured, source: "provider", status: "fresh", validUntil }, now)
}

function report(job: Pick<Job, "id" | "provider">, reading: Reading, now: number): Account {
  const { id, provider } = job
  const obs = observation(provider, reading.result, now)
  if (provider !== "claude") return { id, provider, observation: obs }
  const account = { id, provider, observation: obs } as const
  if (reading.loginEnd === undefined || reading.result === "auth_required") return account
  const days = reading.loginEnd === null ? null : Math.max(0, Math.ceil((reading.loginEnd - now) / 86_400_000))
  return days !== null && days > 7 ? account : { ...account, loginEndsInDays: days }
}

const timeout = Effect.succeed<Reading>({ result: "timeout" })

export const collect = Effect.fnUntraced(function*(jobs: readonly Job[], budgetMs: number) {
  const end = (yield* Clock.currentTimeMillis) + budgetMs
  const readings = yield* Effect.forEach(jobs, job => Effect.gen(function*() {
    const left = end - (yield* Clock.currentTimeMillis)
    const reading = left <= 0 ? yield* timeout : yield* job.read.pipe(
      Effect.catchDefect(() => Effect.succeed<Reading>({ result: "auth_unverified" })),
      Effect.timeoutOrElse({ duration: Math.min(left, 5000), orElse: () => timeout }),
    )
    return { id: job.id, provider: job.provider, reading }
  }), { concurrency: 8 })
  const now = yield* Clock.currentTimeMillis
  return {
    version: "subquo.v1", writtenAt: new Date(now).toISOString(),
    accounts: readings.map(item => report(item, item.reading, now)),
  } satisfies Snapshot
})
