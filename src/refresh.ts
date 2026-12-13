import { Effect } from "effect"
import type { Entry } from "./accounts"
import { collect, type Reading } from "./collection"
import type { Paths } from "./paths"
import { measure } from "./providers/request"
import { resolve, type LoginError } from "./source"
import { publish } from "./storage"
import { withAccounts } from "./writer"

const sample = Effect.fnUntraced(function*(entry: Entry): Effect.fn.Return<Reading, LoginError> {
  const login = yield* resolve(entry)
  const result = yield* measure(login)
  return login.kind === "claude" ? { result, loginEnd: login.loginEnd } : { result }
}, Effect.catchTag("LoginError", error => Effect.succeed({ result: error.code })))

export async function refresh(files: Paths, elapsed: () => number) {
  return withAccounts(files, async list => {
    const jobs = list.map(entry => ({ id: entry.id, provider: entry.provider, read: sample(entry) }))
    const snapshot = await Effect.runPromise(collect(jobs, 9500 - elapsed()))
    await publish(files.snapshot, snapshot)
    return "published" as const
  })
}
