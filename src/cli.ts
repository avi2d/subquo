#!/usr/bin/env -S bun --config=/dev/null --no-env-file
import { isAbsolute } from "node:path"
import { regularFile } from "./files"
import { paths } from "./paths"
import { read } from "./read"

const usage = "Usage: subquo refresh [--renew-idle <id>] | subquo read [--json]"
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
    const input = await regularFile(files.snapshot).catch(() => undefined)
    const output = input && read(input, flag === "--json", Date.now)
    if (!output) return fail("No readable subquo snapshot.")
    await Bun.write(Bun.stdout, output + "\n")
    return
  }
  if (command === "refresh" && args.length === 1) {
    const { refresh } = await import("./refresh")
    const result = await refresh(files, () => performance.now())
    if (result === "invalid_list") fail("Could not read the subquo account list.")
    return
  }
  const id = args[2]
  if (command === "refresh" && flag === "--renew-idle" && args.length === 3 && id) {
    const { renewIdle } = await import("./renewal")
    const { vendor } = await import("./providers/renew")
    const warning = setTimeout(() => console.error("The vendor tool is still running. Let it finish before retrying."), 45000)
    const result = await renewIdle(files, id, { run: vendor(home), now: Date.now }).finally(() => clearTimeout(warning))
    if (result === "busy") return fail("Another refresh or renewal is running.")
    if (result === "invalid_list") return fail("Could not read the subquo account list.")
    if (result === "unknown_account") return fail("Not an enrolled subquo account.")
    console.log(result)
    if (result === "auth_required" || result === "auth_unverified") process.exitCode = 1
    return
  }
  fail(usage)
}

const limit = command === "read" ? 1000 : command === "refresh" && args.length === 1 ? 10000 : undefined
if (limit) setTimeout(() => process.exit(1), Math.max(0, limit - performance.now())).unref()
await main().catch(() => fail("Could not run subquo."))
