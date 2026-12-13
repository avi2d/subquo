import { lstat, readFile } from "node:fs/promises"
import { Effect, Schema as S } from "effect"
import type { Entry, Keychain } from "./accounts"
import { identify } from "./login"

export class LoginError extends S.TaggedError<LoginError>()("LoginError", {
  code: S.Literals(["auth_required", "auth_unverified"]),
}) {}

async function keychain(login: Keychain, signal: AbortSignal) {
  if (process.platform !== "darwin") return
  const child = Bun.spawn(["/usr/bin/security", "find-generic-password", "-s", login.service, "-w"], {
    stdin: "ignore", stdout: "pipe", stderr: "ignore", env: {}, signal, killSignal: "SIGKILL",
  })
  const output = await new Response(child.stdout).text()
  if (await child.exited === 0) return output
  return undefined
}

async function local(path: string, signal: AbortSignal) {
  if (!(await lstat(path)).isFile()) return
  return readFile(path, { encoding: "utf8", signal })
}

export const resolve = Effect.fnUntraced(function*(entry: Entry) {
  const { login } = entry
  const content = yield* Effect.tryPromise({
    try: signal => login.store === "file" ? local(login.path, signal) : keychain(login, signal),
    catch: error => new LoginError({
      code: login.store === "file" && error instanceof Error && "code" in error && error.code === "ENOENT"
        ? "auth_required" : "auth_unverified",
    }),
  })
  const selected = content && identify(entry.provider, content)
  if (!selected) return yield* new LoginError({ code: "auth_unverified" })
  return selected
})
