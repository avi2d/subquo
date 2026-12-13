import { Schema as S } from "effect"
import { Percent, type Limit } from "../domain"
import { decoder, limits, optional, reset } from "./shared"

const times = { resets_at: optional, reset_at: optional, reset_after_seconds: optional }
const Bucket = S.optionalKey(S.NullOr(S.Struct({ utilization: Percent, ...times })))
const decodeScope = decoder(S.Struct({ model: S.Struct({
  id: S.optionalKey(S.NullOr(S.String)), display_name: S.optionalKey(S.NullOr(S.String)),
}) }))
const Fields = S.Struct({
  limits: S.optionalKey(S.NullOr(S.Array(S.Struct({
    kind: S.Literals(["session", "weekly_all", "weekly_scoped"]),
    scope: optional, percent: Percent, ...times,
  })))),
  five_hour: Bucket, seven_day: Bucket, seven_day_opus: Bucket, seven_day_sonnet: Bucket,
  seven_day_haiku: Bucket, seven_day_fable: Bucket,
})
const decode = decoder(S.StructWithRest(Fields, [S.Record(S.String, S.Unknown)]))

function family(scope: unknown) {
  const model = decodeScope(scope)?.model
  if (!model) return
  const words = [model.id, model.display_name].join(" ").toLowerCase().split(/[^a-z0-9]+/u)
  const matches = ["opus", "sonnet", "haiku", "fable"].filter(f => words.includes(f))
  return matches.length === 1 ? matches[0] : undefined
}

export function claude(raw: unknown, now: number) {
  const payload = decode(raw)
  if (!payload) return
  for (const [key, value] of Object.entries(payload)) {
    if (Object.hasOwn(Fields.fields, key) || !/^(?:five_hour|seven_day)_/u.test(key)) continue
    if (value && typeof value === "object" && ("utilization" in value || "percent" in value)) return
  }
  const result: Limit[] = []
  for (const limit of payload.limits ?? []) {
    const scope = limit.kind === "weekly_scoped" ? family(limit.scope) : "all"
    if (!scope) return
    const id = limit.kind === "session" ? "five-hour" : scope === "all" ? "weekly" : scope + "-weekly"
    result.push({
      id, scope, percentLeft: 100 - limit.percent,
      resetsAt: reset(limit.resets_at ?? limit.reset_at, limit.reset_after_seconds, now),
    })
  }
  for (const [bucket, id, scope] of [
    [payload.five_hour, "five-hour", "all"], [payload.seven_day, "weekly", "all"],
    [payload.seven_day_opus, "opus-weekly", "opus"], [payload.seven_day_sonnet, "sonnet-weekly", "sonnet"],
    [payload.seven_day_haiku, "haiku-weekly", "haiku"], [payload.seven_day_fable, "fable-weekly", "fable"],
  ] as const) {
    if (!bucket) continue
    const percentLeft = 100 - bucket.utilization
    const resetsAt = reset(bucket.resets_at ?? bucket.reset_at, bucket.reset_after_seconds, now)
    const structured = result.find(window => window.id === id)
    if (structured) {
      if (structured.scope !== scope || structured.percentLeft !== percentLeft || structured.resetsAt !== resetsAt) return
      continue
    }
    result.push({ id, scope, percentLeft, resetsAt })
  }
  return limits(result)
}
