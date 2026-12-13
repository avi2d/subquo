import { lstat, readFile } from "node:fs/promises"
import { join } from "node:path"
import { Option, Schema as S } from "effect"
import { Label } from "./domain"

const path = S.String.check(S.isPattern(/^\/(?:[^/\p{Cc}]+\/)*[^/\p{Cc}]+$/u),
  S.makeFilter(s => !s.split("/").some(part => part === "." || part === "..")))
const file = (suffix: string) => S.Struct({
  store: S.Literal("file"), path: path.check(S.makeFilter(value => value.endsWith(suffix))),
})
export const defaultService = "Claude Code-credentials"
const Keychain = S.Struct({
  store: S.Literal("macos-keychain"), config_dir: path, service: S.NonEmptyString,
}).check(S.makeFilter(({ config_dir, service }) => {
  if (service === defaultService) return config_dir === join(Bun.env.HOME ?? "", ".claude")
  const hash = Bun.CryptoHasher.hash("sha256", config_dir.normalize("NFC"), "hex").slice(0, 8)
  return service === defaultService + "-" + hash
}))
export type Keychain = typeof Keychain.Type
const Entry = S.Union([
  S.Struct({ id: Label, provider: S.Literal("claude"), login: S.Union([file("/.credentials.json"), Keychain]) }),
  S.Struct({ id: Label, provider: S.Literal("codex"), login: file("/auth.json") }),
  S.Struct({ id: Label, provider: S.Literal("opencode-go"), login: file("/opencode/auth.json") }),
])
export type Entry = typeof Entry.Type
const Config = S.Struct({ accounts: S.Array(Entry) }).check(S.makeFilter(({ accounts }) =>
  new Set(accounts.map(a => a.id)).size === accounts.length))
const parse = S.decodeUnknownOption(Config, { onExcessProperty: "error" })

export async function accounts(file: string) {
  try {
    const info = await lstat(file)
    if (!info.isFile() || (info.mode & 0o777) !== 0o600) return
    const config = parse(Bun.TOML.parse(await readFile(file, "utf8")))
    return Option.getOrUndefined(config)?.accounts
  } catch {
    return undefined
  }
}
