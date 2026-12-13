import { Schema as S } from "effect"
import { Percent, type Limit } from "../domain"
import { decoder, limits, optional, reset, seconds } from "./shared"

const Window = S.Struct({
  used_percent: Percent, limit_window_seconds: S.optionalKey(seconds),
  reset_at: optional, reset_after_seconds: optional,
})
const Pair = S.Struct({
  primary_window: S.optionalKey(S.NullOr(Window)), secondary_window: S.optionalKey(S.NullOr(Window)),
})
const Additional = S.Struct({
  metered_feature: S.optionalKey(S.NullOr(S.String)), limit_name: S.optionalKey(S.NullOr(S.String)),
  rate_limit: S.optionalKey(S.NullOr(Pair)),
})
const decode = decoder(S.Struct({
  rate_limit: S.optionalKey(S.NullOr(Pair)), code_review_rate_limit: S.optionalKey(S.NullOr(Pair)),
  additional_rate_limits: S.optionalKey(S.NullOr(S.Array(S.NullOr(Additional)))),
}))

function model(item: typeof Additional.Type) {
  switch ((item.metered_feature ?? item.limit_name)?.toLowerCase()) {
    case "spark":
      return "spark" as const
    case "gpt-5.3-codex-spark":
      return "gpt_5_3_codex_spark" as const
    case "gpt-preview-spark":
      return "gpt_preview_spark" as const
    case "codex_previewfeature":
      return "codex_previewfeature" as const
    default:
      return undefined
  }
}

type Scope = "all" | "code-review" | NonNullable<ReturnType<typeof model>>

function windowId(scope: Scope, duration: number) {
  const other = `window-${duration}s`
  if (scope !== "all" && scope !== "code-review") return `model-${scope}-` + (duration === 18000 ? "5h" : duration === 604800 ? "7d" : other)
  const name = duration === 18000 ? "five-hour" : duration === 604800 ? "weekly" : other
  return scope === "all" ? name : "review-" + name
}

export function codex(raw: unknown, now: number) {
  const payload = decode(raw)
  if (!payload) return
  const windows: Limit[] = []
  function add(pair: typeof Pair.Type | null | undefined, scope: Scope) {
    if (!pair) return
    for (const [value, fallback] of [[pair.primary_window, 18000], [pair.secondary_window, 604800]] as const) {
      if (!value) continue
      windows.push({
        scope, id: windowId(scope, value.limit_window_seconds ?? fallback),
        percentLeft: 100 - value.used_percent, resetsAt: reset(value.reset_at, value.reset_after_seconds, now),
      })
    }
  }
  add(payload.rate_limit, "all")
  add(payload.code_review_rate_limit, "code-review")
  for (const item of payload.additional_rate_limits ?? []) {
    if (!item?.rate_limit) continue
    const scope = model(item)
    if (!scope) return
    add(item.rate_limit, scope)
  }
  return limits(windows)
}
