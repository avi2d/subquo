import { Schema as S } from "effect"
import { Percent, type Limit } from "../domain"
import { decoder, limits, optional, reset, seconds } from "./shared"

const amount = S.optionalKey(S.NullOr(Percent))
const duration = S.optionalKey(seconds)
const Bucket = S.optionalKey(S.NullOr(S.Struct({
  percentRemaining: amount, remainingPercent: amount, percent: amount, percentUsed: amount,
  usedPercent: amount, usagePercent: amount, status: S.optionalKey(S.Literals(["ok", "rate-limited"])),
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
    const remaining = new Set([b.percentRemaining, b.remainingPercent].filter(n => n != null))
    for (const used of [b.percent, b.percentUsed, b.usedPercent, b.usagePercent]) {
      if (used != null) remaining.add(100 - used)
    }
    if (b.status === "rate-limited") remaining.add(0)
    const [percentLeft] = remaining
    if (remaining.size !== 1 || percentLeft === undefined) return
    const durations = new Set([
      b.windowSeconds, b.window_seconds, b.cycleSeconds, b.cycle_seconds,
      b.durationSeconds, b.duration_seconds, b.periodSeconds, b.period_seconds,
    ].filter(n => n !== undefined))
    if (durations.size > 1) return
    result.push({
      id: name === "rolling" && durations.has(18000) ? "five-hour" : name,
      scope: "all", percentLeft,
      resetsAt: reset(b.resetsAt ?? b.resetAt ?? b.reset_at ?? b.nextResetTime, b.resetInSec ?? b.reset_in_sec, now),
    })
  }
  return limits(result)
}
