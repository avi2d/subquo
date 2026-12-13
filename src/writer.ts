import { accounts, type Entry } from "./accounts"
import type { Paths } from "./paths"
import { withWriter } from "./storage"

export async function withAccounts<A>(files: Paths, run: (entries: readonly Entry[]) => Promise<A>) {
  const result = await withWriter(files.state, async () => {
    const list = await accounts(files.list)
    return list ? run(list) : "invalid_list" as const
  })
  return result.busy ? "busy" : result.value
}
