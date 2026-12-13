import { expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { join } from "node:path"
import { rm, writeFile } from "node:fs/promises"
import { accessToken, piLogin } from "./codex-login"
import { sandbox } from "./process"

const args = ["refresh", "--renew-idle", "example"]

function native(exp: number, account = "example") {
  return { tokens: {
    account_id: account, refresh_token: crypto.randomUUID(),
    access_token: accessToken({ exp }),
  } }
}

async function setup(box: Awaited<ReturnType<typeof sandbox>>) {
  const file = join(box.home, "auth.json")
  await box.enroll(`[[accounts]]
id="example"
provider="codex"
login={store="file",path=${JSON.stringify(file)}}`)
  const executable = join(box.home, "codex")
  const started = join(box.home, "started")
  await writeFile(executable, `#!${process.execPath} --no-env-file
    import { writeFileSync, renameSync, existsSync } from "node:fs"
    const home = process.env.HOME
    writeFileSync(home + "/started", "1")
    if (process.env.CODEX_HOME !== home) process.exit(2)
    if (!process.argv.includes("app-server")) process.exit(3)
    while (existsSync(home + "/hold")) {
      if (performance.now() > 3500) process.exit(5)
      await Bun.sleep(10)
    }
    const input = (await import("node:readline")).createInterface({ input: process.stdin })
    if (existsSync(home + "/malformed")) {
      console.log("{invalid")
      const timeout = setTimeout(() => {
        writeFileSync(home + "/stalled", "1")
        process.exit(1)
      }, 1000)
      for await (const _line of input) {}
      clearTimeout(timeout)
      process.exit(0)
    }
    let ready = false
    for await (const line of input) {
      const rpc = JSON.parse(line)
      if (rpc.method === "initialize") console.log(JSON.stringify({ id:rpc.id, result:{userAgent:"example"} }))
      else if (rpc.method === "initialized") ready = true
      else if (ready && rpc.method === "account/read" && rpc.params.refreshToken === true) {
        if (existsSync(home + "/next")) renameSync(home + "/next", home + "/auth.json")
        console.log(JSON.stringify({ id:rpc.id, result:{account:{type:"chatgpt"}} }))
      } else process.exit(4)
    }
  `, { mode: 0o700 })
  return { file, started }
}

test.skipIf(process.platform !== "linux")("a Claude expiry in seconds cannot start a renewal or look expired", async () => {
  await using box = await sandbox()
  const file = join(box.home, ".credentials.json")
  await box.enroll(`[[accounts]]
id="example"
provider="claude"
login={store="file",path=${JSON.stringify(file)}}`)
  await writeFile(join(box.home, "claude"), '#!/bin/sh\necho 1 > "$HOME/started"\n', { mode: 0o700 })
  const accessToken = crypto.randomUUID()
  const refreshToken = crypto.randomUUID()
  const login = (expiresAt: number) => writeFile(file, JSON.stringify({
    claudeAiOauth: { accessToken, refreshToken, expiresAt },
  }))
  const now = Date.now()
  await login(Math.floor((now + 60000) / 1000))
  expect(await box.run(args)).toEqual({ exit: 1, out: "auth_unverified\n", err: "" })
  expect(existsSync(join(box.home, "started"))).toBe(false)
  await login(now - 60000)
  expect(await box.run(args)).toEqual({ exit: 1, out: "auth_unverified\n", err: "" })
  expect(existsSync(join(box.home, "started"))).toBe(true)
})

test("a malformed reply closes the RPC input instead of leaving both processes waiting", async () => {
  await using box = await sandbox()
  const { file } = await setup(box)
  await writeFile(file, JSON.stringify(native(1)))
  await writeFile(join(box.home, "malformed"), "")
  expect(await box.run(args)).toEqual({ exit: 1, out: "auth_unverified\n", err: "" })
  expect(existsSync(join(box.home, "stalled"))).toBe(false)
})

async function expectNoLogin(box: Awaited<ReturnType<typeof sandbox>>, started: string) {
  const mock = join(box.home, "offline.ts")
  await writeFile(mock, 'globalThis.fetch=async()=>{await Bun.write(process.env.HOME+"/network","1");throw Error()}')
  expect((await box.run(["refresh"], mock)).exit).toBe(0)
  expect(JSON.parse((await box.run(["read", "--json"])).out).accounts[0].observation).toEqual({
    status: "unavailable", code: "auth_unverified",
  })
  expect(await box.run(args, mock)).toEqual({ exit: 1, out: "auth_unverified\n", err: "" })
  expect(existsSync(join(box.home, "network"))).toBe(false)
  expect(existsSync(started)).toBe(false)
}

test("Pi's direct ChatGPT login cannot substitute for Codex or reach its usage API", async () => {
  await using box = await sandbox()
  const { file, started } = await setup(box)
  const openai = {
    type: "oauth", access: crypto.randomUUID(), refresh: crypto.randomUUID(), expires: Date.now() + 60000,
    clientId: crypto.randomUUID(), scopes: ["chatgpt.tokens.use.direct"],
  }
  await writeFile(file, JSON.stringify({ openai }))
  await expectNoLogin(box, started)
})

test("a conflicting or missing Pi account claim cannot trigger a request or renewal", async () => {
  await using box = await sandbox()
  const { file, started } = await setup(box)
  const login = piLogin("example")
  for (const access of [piLogin("different").access, accessToken({}), crypto.randomUUID()]) {
    await writeFile(file, JSON.stringify({ "openai-codex": { ...login, access } }))
    await expectNoLogin(box, started)
  }
})

test("mixed credentials cannot start a second login or call a provider", async () => {
  await using box = await sandbox()
  const { file, started } = await setup(box)
  const pi = piLogin("example")
  await writeFile(file, JSON.stringify({ "openai-codex": pi, ...native(1) }))
  await expectNoLogin(box, started)
  await writeFile(file, JSON.stringify({ "openai-codex": pi }))
  expect((await box.run(args)).out).toBe("not_supported\n")
  await writeFile(file, JSON.stringify(native(Date.now() / 1000 + 600)))
  expect((await box.run(args)).out).toBe("not_needed\n")
  expect(existsSync(started)).toBe(false)
})

test("a renewal blocks both writers but not a reader of the previous snapshot", async () => {
  await using box = await sandbox()
  const { file, started } = await setup(box)
  expect((await box.run(["refresh"])).exit).toBe(0)
  const previous = await box.run(["read", "--json"])
  expect(previous.exit).toBe(0)
  await writeFile(file, JSON.stringify(native(1)))
  const hold = join(box.home, "hold")
  const mock = join(box.home, "offline.ts")
  await writeFile(mock, 'globalThis.fetch=async()=>{await Bun.write(process.env.HOME+"/network","1");throw Error()}')
  await writeFile(hold, "")
  const renewal = box.run(args)
  try {
    const until = performance.now() + 2000
    while (!existsSync(started) && performance.now() < until) await Bun.sleep(10)
    expect(existsSync(started)).toBe(true)
    expect((await box.run(["refresh"], mock)).exit).toBe(0)
    expect(existsSync(join(box.home, "network"))).toBe(false)
    expect(await box.run(["read", "--json"])).toEqual(previous)
    const other = await box.run(args)
    expect(other.exit).toBe(1)
    expect(other.err).toContain("running")
  } finally {
    await rm(hold)
    await renewal
  }
  expect((await renewal).out).toBe("auth_unverified\n")
})

test("vendor success alone cannot renew an unchanged or substituted Codex login", async () => {
  await using box = await sandbox()
  const { file, started } = await setup(box)
  for (const account of [undefined, "different", "example"]) {
    await writeFile(file, JSON.stringify(native(1)))
    if (account) await writeFile(join(box.home, "next"), JSON.stringify(native(Date.now() / 1000 + 600, account)))
    const result = await box.run(args)
    expect(existsSync(started)).toBe(true)
    expect(result).toEqual(account === "example"
      ? { exit: 0, out: "renewed\n", err: "" }
      : { exit: 1, out: "auth_unverified\n", err: "" })
  }
})
