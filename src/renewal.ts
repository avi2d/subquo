import { Effect } from "effect"
import type { Entry } from "./accounts"
import type { Paths } from "./paths"
import { resolve } from "./source"
import type { vendor } from "./providers/renew"
import { withAccounts } from "./writer"

type Renewal = { run: ReturnType<typeof vendor>; now: () => number }

function selected(entry: Entry) {
  return Effect.runPromise(resolve(entry).pipe(
    Effect.catchTag("LoginError", error => Effect.succeed(error.code)),
    Effect.timeoutOrElse({ duration: 5000, orElse: () => Effect.succeed("auth_unverified" as const) }),
  ))
}

async function renew(entry: Entry, { run, now }: Renewal) {
  if (entry.provider === "opencode-go") return "not_supported"
  const before = await selected(entry)
  if (typeof before === "string") return before
  if (before.kind === "pi" || before.kind === "opencode-go") return "not_supported"
  if (before.expires === undefined) return "auth_unverified"
  if (before.expires > now()) return "not_needed"
  if (!before.renewable) return "auth_unverified"

  const accepted = await run(entry)
  const after = await selected(entry)
  if (typeof after === "string") return after
  if (!accepted || after.kind !== before.kind) return "auth_unverified"
  if (before.kind === "codex" && after.kind === "codex" && before.accountId !== after.accountId) return "auth_unverified"
  return after.expires !== undefined && after.expires > now() ? "renewed" : "auth_unverified"
}

export async function renewIdle(files: Paths, id: string, renewal: Renewal) {
  return withAccounts(files, async list => {
    const entry = list.find(account => account.id === id)
    if (!entry) return "unknown_account" as const
    return renew(entry, renewal).catch(() => "auth_unverified" as const)
  })
}
