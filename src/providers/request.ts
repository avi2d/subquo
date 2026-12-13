import { Clock, Effect, Schema as S } from "effect"
import type { Login } from "../login"
import type { Measurement } from "../collection"
import { claude } from "./claude"
import { codex } from "./codex"
import { openCode } from "./opencode"
import { decoder } from "./shared"

const json = decoder(S.fromJsonString(S.Unknown))
class RequestError extends S.TaggedError<RequestError>()("RequestError", {
  reason: S.Literals(["timeout", "transport", "rejection", "forbidden", "rate_limited", "format"]),
}) {}

function target(login: Login) {
  const headers: Record<string, string> = { accept: "application/json", authorization: "Bearer " + login.access }
  if (login.kind === "claude") {
    headers["anthropic-beta"] = "oauth-2025-04-20"
    headers["User-Agent"] = "claude-code/2.1.202"
    return { headers, urls: ["https://api.anthropic.com/api/oauth/usage"], parse: claude }
  }
  if (login.kind === "opencode-go") {
    return { headers, urls: ["https://opencode.ai/zen/go/v1/usage"], parse: openCode }
  }
  if (login.accountId) headers["ChatGPT-Account-Id"] = login.accountId
  return {
    headers, parse: codex,
    urls: ["https://chatgpt.com/backend-api/wham/usage", "https://chatgpt.com/backend-api/codex/usage"],
  }
}

function transport(error: unknown) {
  const aborted = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")
  return new RequestError({ reason: aborted ? "timeout" : "transport" })
}

const request = Effect.fnUntraced(function*(api: ReturnType<typeof target>, url: string, now: number) {
  const response = yield* Effect.tryPromise({
    try: signal => fetch(url, { signal, redirect: "error", headers: api.headers }),
    catch: transport,
  })
  if (!response.ok) {
    void response.body?.cancel().catch(() => undefined)
    if (response.status === 429) return yield* new RequestError({ reason: "rate_limited" })
    if (response.status === 401) return yield* new RequestError({ reason: "rejection" })
    if (response.status === 403) return yield* new RequestError({ reason: "forbidden" })
    return yield* new RequestError({ reason: "transport" })
  }
  const body = yield* Effect.tryPromise({
    try: async signal => {
      const reader = response.body?.getReader()
      if (!reader) return ""
      const cancel = () => { void reader.cancel().catch(() => undefined) }
      signal.addEventListener("abort", cancel, { once: true })
      const decoder = new TextDecoder()
      let text = ""
      try {
        for (;;) {
          const chunk = await reader.read()
          if (chunk.done) return text + decoder.decode()
          text += decoder.decode(chunk.value, { stream: true })
          if (text.length > 1_048_576) {
            cancel()
            return ""
          }
        }
      } finally {
        signal.removeEventListener("abort", cancel)
      }
    },
    catch: transport,
  })
  const windows = api.parse(json(body), now)
  if (!windows) return yield* new RequestError({ reason: "format" })
  return { observedAt: new Date(now).toISOString(), windows } satisfies Measurement
})

export const measure = Effect.fnUntraced(function*(login: Login) {
  const now = yield* Clock.currentTimeMillis
  const expires = login.kind === "opencode-go" ? undefined : login.expires
  if (login.kind === "claude" && expires !== undefined && expires <= now) return "auth_unverified" as const
  const api = target(login)
  let denied = false
  for (const url of api.urls) {
    const attempt = yield* request(api, url, now).pipe(Effect.catchTag("RequestError", error => Effect.succeed(error.reason)))
    if (typeof attempt !== "string") return attempt
    if (attempt === "rate_limited" || attempt === "timeout") return attempt
    if (attempt === "format" || attempt === "forbidden") return "auth_unverified" as const
    if (attempt === "rejection" && (expires === undefined || expires > (yield* Clock.currentTimeMillis))) denied = true
  }
  return denied ? "auth_required" as const : "auth_unverified" as const
})
