import { dirname } from "node:path"
import { Readable } from "node:stream"
import { createInterface } from "node:readline"
import { Schema as S } from "effect"
import { defaultService, type Entry } from "../accounts"
import { decoder } from "./shared"

const notification = decoder(S.fromJsonString(S.Struct({ method: S.NonEmptyString })))
const reply = decoder(S.fromJsonString(S.Struct({
  id: S.Int, result: S.optionalKey(S.Struct({
    account: S.optionalKey(S.NullOr(S.Struct({ type: S.String }))),
  })),
})))

type Renewable = Exclude<Entry, { provider: "opencode-go" }>

export function vendor(home: string) {
  const env = { HOME: home, PATH: Bun.env.PATH ?? "" }
  return async (entry: Renewable) => {
    if (entry.provider === "codex") return renewCodex(env, dirname(entry.login.path))
    const source = entry.login
    if ((process.platform === "darwin") !== (source.store === "macos-keychain")) return false
    const directory = source.store === "file" ? dirname(source.path) :
      source.service === defaultService ? undefined : source.config_dir
    return renewClaude(env, directory)
  }
}

function renewClaude(env: Record<string, string>, directory?: string) {
  const child = Bun.spawn(["claude", "doctor"], {
    env: directory ? { ...env, CLAUDE_CONFIG_DIR: directory } : env,
    stdin: "ignore", stdout: "ignore", stderr: "ignore",
  })
  return child.exited.then(code => code === 0)
}

async function renewCodex(env: Record<string, string>, directory: string) {
  const child = Bun.spawn(["codex", "-c", 'cli_auth_credentials_store="file"', "app-server"], {
    env: { ...env, CODEX_HOME: directory }, stdin: "pipe", stdout: "pipe", stderr: "ignore",
  })
  const send = async (message: object) => {
    await child.stdin.write(JSON.stringify(message) + "\n")
    await child.stdin.flush()
  }
  let accepted = false
  let requested = false
  try {
    await send({ id: 1, method: "initialize", params: { clientInfo: { name: "subquo", version: "1" } } })
    for await (const line of createInterface({ input: Readable.from(child.stdout) })) {
      const rpc = reply(line)
      if (!rpc) {
        if (notification(line)) continue
        break
      }
      if (rpc.id === 1 && !requested) {
        if (!rpc.result) break
        await send({ method: "initialized" })
        await send({ id: 2, method: "account/read", params: { refreshToken: true } })
        requested = true
      } else if (rpc.id === 2 && requested) {
        accepted = rpc.result?.account?.type === "chatgpt"
        break
      } else {
        break
      }
    }
  } finally {
    try {
      await child.stdin.end()
    } finally {
      await child.exited
    }
  }
  return accepted && child.exitCode === 0
}
