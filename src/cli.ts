#!/usr/bin/env -S bun --no-env-file
import { isAbsolute } from "node:path"
import { paths } from "./paths"
import { read } from "./read"

const usage = "Usage: subquo refresh | subquo read [--json]"
const args = Bun.argv.slice(2)
const [command, flag] = args

function fail(message: string) {
  console.error(message)
  process.exitCode = 1
}

async function main() {
  if (command === "--help" && args.length === 1) return console.log(usage)
  const home = Bun.env.HOME
  if (!home || !isAbsolute(home)) return fail("An absolute HOME is required.")
  const files = paths(home, Bun.env.XDG_STATE_HOME)
  if (command === "read" && (args.length === 1 || (args.length === 2 && flag === "--json"))) {
    const output = await read(files.snapshot, flag === "--json").catch(() => undefined)
    if (!output) return fail("No readable subquo snapshot.")
    await Bun.write(Bun.stdout, output + "\n")
    return
  }
  if (command === "refresh" && args.length === 1) {
    const { refresh } = await import("./refresh")
    if (!await refresh(files)) fail("Could not read the subquo account list.")
    return
  }
  fail(usage)
}

const limit = command === "read" ? 1000 : command === "refresh" && args.length === 1 ? 10000 : undefined
if (limit) setTimeout(() => process.exit(1), Math.max(0, limit - performance.now())).unref()
await main().catch(() => fail("Could not run subquo."))
