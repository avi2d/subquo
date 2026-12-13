import { dirname } from "node:path"
import { Effect } from "effect"
import { accounts, defaultService, type Entry } from "./accounts"
import type { Paths } from "./paths"
import { renewClaude, renewCodex } from "./providers/renew"
import { resolve } from "./source"
import { withWriter } from "./storage"

function selected(entry: Entry) {
  return Effect.runPromise(resolve(entry).pipe(
    Effect.catchTag("LoginError", error => Effect.succeed(error.code)),
    Effect.timeoutOrElse({ duration: 5000, orElse: () => Effect.succeed("auth_unverified" as const) }),
  ))
}

async function renew(entry: Entry, env: Record<string, string>) {
  if (entry.provider === "opencode-go") return "not_supported"
  const before = await selected(entry)
  if (typeof before === "string") return before
  if (before.kind === "pi" || before.kind === "opencode-go") return "not_supported"
  if (before.expires === undefined) return "auth_unverified"
  if (before.expires > Date.now()) return "not_needed"
  if (!before.renewable) return "auth_unverified"

  const source = entry.login
  let accepted: boolean
  if (before.kind === "codex") {
    if (source.store !== "file") return "auth_unverified"
    accepted = await renewCodex(env, dirname(source.path))
  } else {
    if ((process.platform === "darwin") !== (source.store === "macos-keychain")) return "auth_unverified"
    const directory = source.store === "file" ? dirname(source.path) :
      source.service === defaultService ? undefined : source.config_dir
    accepted = await renewClaude(env, directory)
  }

  const after = await selected(entry)
  if (typeof after === "string") return after
  if (!accepted || after.kind !== before.kind) return "auth_unverified"
  if (before.kind === "codex" && after.kind === "codex" && before.accountId !== after.accountId) return "auth_unverified"
  return after.expires !== undefined && after.expires > Date.now() ? "renewed" : "auth_unverified"
}

export async function renewIdle(files: Paths, id: string, home: string) {
  const result = await withWriter(files.state, async () => {
    const list = await accounts(files.list)
    if (!list) return "invalid_list"
    const entry = list.find(account => account.id === id)
    if (!entry) return "unknown_account"
    const env = { HOME: home, PATH: Bun.env.PATH ?? "" }
    return renew(entry, env).catch(() => "auth_unverified" as const)
  })
  return result.busy ? "busy" : result.value
}
