import { Schema as S } from "effect"
import type { Entry } from "./accounts"
import { decoder } from "./providers/shared"

const text = S.String.check(S.isPattern(/^[^\s\p{Cc}]+$/u))
const maybe = S.optionalKey(text)
const json = decoder(S.fromJsonString(S.Unknown))
const hasEntry = decoder(S.Record(S.String, S.Unknown))
const ClaudeExpiry = S.Int.check(S.isBetween({ minimum: Date.UTC(2020, 0), maximum: 8.64e15 }))
const claude = decoder(S.Struct({
  accessToken: maybe, access_token: maybe, refreshToken: maybe,
  expiresAt: S.optionalKey(ClaudeExpiry), refreshTokenExpiresAt: S.optionalKey(S.Unknown),
}))
const loginEnd = decoder(ClaudeExpiry)
const jwt = decoder(S.StringFromBase64Url.pipe(S.decodeTo(S.fromJsonString(S.Unknown))))
const auth = "https://api.openai.com/auth"
const piIdentity = decoder(S.Struct({ [auth]: S.Struct({ chatgpt_account_id: text }) }))
const pi = decoder(S.Struct({
  type: S.Literal("oauth"), access: text, accountId: text, expires: S.Finite,
}).check(S.makeFilter(({ access, accountId }) =>
  piIdentity(claims(access))?.[auth].chatgpt_account_id === accountId)))
const ids = { accountId: maybe, account_id: maybe }
const native = decoder(S.Struct({
  ...ids, tokens: S.Struct({ ...ids, access_token: maybe, accessToken: maybe, refresh_token: maybe }),
}))
const expiry = decoder(S.Struct({ exp: S.Finite }))
const go = decoder(S.Struct({ key: maybe, apiKey: maybe, api_key: maybe }))

function claims(access: string) {
  const parts = access.split(".")
  return parts.length === 3 ? jwt(parts[1]) : undefined
}

function single(...values: (string | undefined)[]) {
  const unique = new Set(values.filter(value => value !== undefined))
  if (unique.size > 1) return null
  return unique.values().next().value
}

export function identify(provider: Entry["provider"], content: string) {
  const raw = hasEntry(json(content))
  if (!raw) return
  if (provider === "opencode-go") {
    const key = go(raw["opencode-go"])
    const access = key && single(key.key, key.apiKey, key.api_key)
    if (!access) return
    return { kind: "opencode-go", access } as const
  }
  if (provider === "claude") {
    const data = claude("claudeAiOauth" in raw ? raw.claudeAiOauth : raw)
    const access = data && single(data.accessToken, data.access_token)
    if (!data || !access) return
    return {
      kind: "claude", access, expires: data.expiresAt, renewable: !!data.refreshToken,
      loginEnd: loginEnd(data.refreshTokenExpiresAt) ?? null,
    } as const
  }
  if ("openai-codex" in raw) {
    if ("tokens" in raw) return
    const data = pi(raw["openai-codex"])
    if (!data) return
    return { kind: "pi", access: data.access, accountId: data.accountId, expires: data.expires } as const
  }
  const data = native(raw)
  if (!data) return
  const { tokens } = data
  const access = single(tokens.access_token, tokens.accessToken)
  const accountId = single(data.accountId, data.account_id, tokens.account_id, tokens.accountId)
  if (!access || accountId === null) return
  const exp = expiry(claims(access))?.exp
  return {
    kind: "codex", access, accountId, expires: exp === undefined ? undefined : exp * 1000,
    renewable: !!tokens.refresh_token,
  } as const
}
export type Login = NonNullable<ReturnType<typeof identify>>
