import { Effect } from "effect"
import { accounts, type Entry } from "./accounts"
import { collect, type Reading } from "./collection"
import type { Paths } from "./paths"
import { measure } from "./providers/request"
import { resolve, type LoginError } from "./source"
import { publish, withWriter } from "./storage"

const sample = Effect.fnUntraced(function*(entry: Entry): Effect.fn.Return<Reading, LoginError> {
  const login = yield* resolve(entry)
  const result = yield* measure(login)
  return login.kind === "claude" ? { result, loginEnd: login.loginEnd } : { result }
}, Effect.catchTag("LoginError", error => Effect.succeed({ result: error.code })))

export async function refresh(files: Paths) {
  const outcome = await withWriter(files.state, async () => {
    const list = await accounts(files.list)
    if (!list) return false
    const jobs = list.map(entry => ({ id: entry.id, provider: entry.provider, read: sample(entry) }))
    const snapshot = await Effect.runPromise(collect(jobs, 9500 - performance.now()))
    await publish(files.snapshot, snapshot)
    return true
  })
  return outcome.busy || outcome.value
}
