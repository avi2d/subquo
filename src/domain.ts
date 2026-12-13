import { Option, Schema as S } from "effect"

export const Label = S.String.check(S.isPattern(/^[a-z0-9][a-z0-9_-]{0,63}$/u))
export const Percent = S.Finite.check(S.isBetween({ minimum: 0, maximum: 100 }))
const Timestamp = S.String.check(S.makeFilter(s =>
  Number.isFinite(Date.parse(s)) && new Date(s).toISOString() === s))
const Failure = S.Literals(["auth_required", "auth_unverified", "rate_limited", "timeout"])
export type Failure = typeof Failure.Type
const Reported = S.Struct({
  id: Label, scope: Label, status: S.optionalKey(S.Never),
  percentLeft: S.NullOr(Percent), resetsAt: S.NullOr(Timestamp),
})
export type Limit = typeof Reported.Type
const Absent = S.Struct({
  id: S.Literal("five-hour"), scope: S.Literal("all"), status: S.Literal("not_returned"),
  percentLeft: S.Null, resetsAt: S.Null,
})
export const absent: typeof Absent.Type = {
  id: "five-hour", scope: "all", status: "not_returned", percentLeft: null, resetsAt: null,
}

function distinct(items: readonly { readonly id: string }[]) {
  return new Set(items.map(item => item.id)).size === items.length
}

export const Limits = S.NonEmptyArray(Reported).check(S.makeFilter(distinct))
export type Limits = typeof Limits.Type
const Windows = S.NonEmptyArray(S.Union([Reported, Absent])).check(S.makeFilter(distinct))
export type Windows = typeof Windows.Type
const measurement = { source: S.Literal("provider"), observedAt: Timestamp, windows: Windows }
const Fresh = S.Struct({ ...measurement, status: S.Literal("fresh"), validUntil: Timestamp })
  .check(S.makeFilter(value => Date.parse(value.validUntil) === deadline(value)))
const Observation = S.Union([
  Fresh,
  S.Struct({ ...measurement, status: S.Literal("stale"), code: S.NullOr(Failure) }),
  S.Struct({ status: S.Literal("unavailable"), code: Failure }),
])
export type Observation = typeof Observation.Type

const fields = { id: Label, observation: Observation }
const Account = S.Union([
  S.Struct({
    ...fields, provider: S.Literal("claude"),
    loginEndsInDays: S.optionalKey(S.NullOr(S.Int.check(S.isBetween({ minimum: 0, maximum: 7 })))),
  }).check(S.makeFilter(a => a.loginEndsInDays === undefined ||
    a.observation.status === "fresh" || a.observation.code !== "auth_required")),
  S.Struct({
    ...fields, provider: S.Literals(["codex", "opencode-go"]), loginEndsInDays: S.optionalKey(S.Never),
  }),
])
export type Account = typeof Account.Type

const Snapshot = S.Struct({
  version: S.Literal("subquo.v1"), writtenAt: Timestamp, accounts: S.Array(Account),
}).check(S.makeFilter(({ accounts, writtenAt }) => {
  const now = Date.parse(writtenAt)
  return distinct(accounts) && accounts.every(({ observation: obs }) =>
    obs.status === "unavailable" ||
    (Date.parse(obs.observedAt) <= now && at(obs, now).status === obs.status))
}))
export type Snapshot = typeof Snapshot.Type

const parse = S.decodeUnknownOption(S.fromJsonString(Snapshot))
const validate = S.decodeUnknownOption(Snapshot)

export function decodeSnapshot(input: string) {
  return Option.getOrUndefined(parse(input))
}

export function encodeSnapshot(input: unknown) {
  return Option.getOrUndefined(Option.map(validate(input), value => JSON.stringify(value)))
}

export function deadline(value: Pick<typeof Fresh.Type, "observedAt" | "windows">) {
  return value.windows.reduce((end, w) => w.resetsAt === null ? end : Math.min(end, Date.parse(w.resetsAt)),
    Date.parse(value.observedAt) + 120_000)
}

export function at(obs: Observation, now: number): Observation {
  if (obs.status !== "fresh") return obs
  const { observedAt, windows, source, validUntil } = obs
  if (Date.parse(observedAt) <= now && now < Date.parse(validUntil)) return obs
  return { status: "stale", observedAt, windows, source, code: null }
}
