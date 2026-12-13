import { isAbsolute, join } from "node:path"

export function paths(home: string, stateHome: string | undefined) {
  const base = stateHome && isAbsolute(stateHome) ? stateHome : join(home, ".local", "state")
  const state = join(base, "subquo")
  return {
    state, snapshot: join(state, "snapshot.json"), list: join(home, ".config", "subquo", "accounts.toml"),
  }
}
export type Paths = ReturnType<typeof paths>
