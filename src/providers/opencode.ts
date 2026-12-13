import { Schema as S } from "effect"
import { Percent, type Limit } from "../domain"
import { decoder, limits, optional, reset, seconds } from "./shared"

const amount = S.optionalKey(S.NullOr(Percent))
const duration = S.optionalKey(seconds)
const Bucket = S.optionalKey(S.NullOr(S.Struct({
  percentRemaining: amount, remainingPercent: amount, percent: amount, percentUsed: amount,
  usedPercent: amount, usagePercent: amount, status: S.optionalKey(S.String),
  resetsAt: optional, resetAt: optional, reset_at: optional, nextResetTime: optional,
  resetInSec: optional, reset_in_sec: optional,
  windowSeconds: duration, window_seconds: duration, cycleSeconds: duration, cycle_seconds: duration,
  durationSeconds: duration, duration_seconds: duration, periodSeconds: duration, period_seconds: duration,
})))
const buckets = {
  rolling: Bucket, rollingUsage: Bucket, weekly: Bucket, weeklyUsage: Bucket, monthly: Bucket, monthlyUsage: Bucket,
}
const decode = decoder(S.Struct({ ...buckets, usage: S.optionalKey(S.NullOr(S.Struct(buckets))) }))

export function openCode(raw: unknown, now: number) {
  const payload = decode(raw)
  if (!payload) return
  const result: Limit[] = []
  for (const [name, alias] of [["rolling", "rollingUsage"], ["weekly", "weeklyUsage"], ["monthly", "monthlyUsage"]] as const) {
    const entries = [payload[name], payload[alias], payload.usage?.[name], payload.usage?.[alias]].filter(b => b != null)
    if (entries.length > 1) return
    const b = entries[0]
    if (!b) continue
    const used = b.percent ?? b.percentUsed ?? b.usedPercent ?? b.usagePercent
    const remaining = b.percentRemaining ?? b.remainingPercent
    const percentLeft = remaining ?? (used != null ? 100 - used : b.status?.toLowerCase() === "rate-limited" ? 0 : undefined)
    if (percentLeft === undefined) return
    const length = b.windowSeconds ?? b.window_seconds ?? b.cycleSeconds ?? b.cycle_seconds ??
      b.durationSeconds ?? b.duration_seconds ?? b.periodSeconds ?? b.period_seconds
    result.push({
      id: name === "rolling" && length === 18000 ? "five-hour" : name,
      scope: "all", percentLeft,
      resetsAt: reset(b.resetsAt ?? b.resetAt ?? b.reset_at ?? b.nextResetTime, b.resetInSec ?? b.reset_in_sec, now),
    })
  }
  return limits(result)
}
