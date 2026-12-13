import { Option, Schema as S } from "effect"
import { Limits } from "../domain"

export function decoder<A, I>(schema: S.Codec<A, I>) {
  const decode = S.decodeUnknownOption(schema)
  return (input: unknown) => Option.getOrUndefined(decode(input))
}

export const limits = decoder(Limits)
export const seconds = S.Int.check(S.isGreaterThanOrEqualTo(0))
export const optional = S.optionalKey(S.Unknown)

function iso(ms: number) {
  const date = new Date(ms)
  return Number.isNaN(date.valueOf()) ? null : date.toISOString()
}

export function absolute(input: unknown) {
  if (typeof input === "number") return iso(input < 1e12 ? input * 1000 : input)
  if (typeof input !== "string") return null
  const match = /^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.exec(input)
  if (!match || iso(Date.parse(match[1] + "T00:00:00Z"))?.slice(0, 10) !== match[1]) return null
  return iso(Date.parse(input))
}

export function reset(time: unknown, delay: unknown, now: number) {
  const exact = absolute(time)
  if (exact !== null || delay == null) return exact
  return typeof delay === "number" && delay >= 0 ? iso(now + delay * 1000) : null
}
