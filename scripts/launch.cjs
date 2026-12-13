#!/usr/bin/env node
const { spawnSync } = require("node:child_process")
const { name, version, optionalDependencies } = require("../package.json")

const platform = `${process.platform}-${process.arch}`
const dependency = `${name}-${platform}`
if (!Object.hasOwn(optionalDependencies ?? {}, dependency)) {
  console.error(`No subquo binary for ${platform}.`)
  process.exit(1)
}

let binary
try {
  binary = require.resolve(`${dependency}/subquo-${version}`)
} catch {
  console.error(`Missing ${dependency}@${version}. Reinstall ${name} with npm --include=optional.`)
  process.exit(1)
}

const result = spawnSync(binary, process.argv.slice(2), { stdio: "inherit" })
if (result.error) console.error(`Could not start ${dependency}.`)
if (result.signal) process.kill(process.pid, result.signal)
process.exitCode = result.status ?? 1
