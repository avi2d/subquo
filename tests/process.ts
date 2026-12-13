import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

export const executable = "dist/subquo"

export async function sandbox() {
  const home = await mkdtemp(join(tmpdir(), "quota-"))
  const state = join(home, "state", "subquo")
  const config = join(home, ".config", "subquo")
  await mkdir(state, { recursive: true })
  await mkdir(config, { recursive: true })
  const file = join(state, "snapshot.json")
  const list = join(config, "accounts.toml")
  const env = { HOME: home, XDG_STATE_HOME: join(home, "state"), PATH: home }
  const spawn = (args: string[], preload?: string) => Bun.spawn([
    ...preload
      ? [process.execPath, "--config=/dev/null", "--no-env-file", "--preload", preload, "src/cli.ts"]
      : [executable],
    ...args,
  ], { env, stdin: "ignore", stdout: "pipe", stderr: "pipe" })
  const run = async (args: string[], preload?: string) => {
    const child = spawn(args, preload)
    const [exit, out, err] = await Promise.all([
      child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
    ])
    return { exit, out, err }
  }
  return {
    home, file, list, state, run, spawn, env,
    enroll: (toml: string) => writeFile(list, toml, { mode: 0o600 }),
    [Symbol.asyncDispose]: () => rm(home, { recursive: true, force: true }),
  }
}
