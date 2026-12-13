import { expect, test } from "bun:test"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { piLogin } from "./codex-login"
import { sandbox } from "./process"

test("the same label cannot import quota from another installation or a reassigned login", async () => {
  await using first = await sandbox()
  await using second = await sandbox()
  const file = join(first.home, "auth.json")
  await writeFile(file, JSON.stringify({ tokens: { access_token: crypto.randomUUID() } }))
  const entry = (path: string) => `[[accounts]]
id="example"
provider="codex"
login={store="file",path=${JSON.stringify(path)}}`
  await first.enroll(entry(file))
  const missing = entry(join(second.home, "auth.json"))
  await second.enroll(missing)
  const mock = join(first.home, "network.ts")
  await writeFile(mock, 'globalThis.fetch=async()=>Response.json({rate_limit:{primary_window:{used_percent:25}}})')
  for (const box of [first, second]) expect((await box.run(["refresh"], mock)).exit).toBe(0)
  const unavailable = [{
    id: "example", provider: "codex", observation: { status: "unavailable", code: "auth_required" },
  }]
  expect(JSON.parse((await second.run(["read", "--json"])).out).accounts).toEqual(unavailable)
  expect((await first.run(["read"])).out).toContain("75% left")
  await first.enroll(missing)
  expect((await first.run(["refresh"], mock)).exit).toBe(0)
  const raw = await readFile(first.file, "utf8")
  const saved = JSON.parse(raw)
  expect(saved).toEqual({ version: "subquo.v1", writtenAt: expect.any(String), accounts: unavailable })
  await rm(first.list)
  expect(JSON.parse((await first.run(["read", "--json"])).out)).toEqual(saved)
  expect((await first.run(["read"])).out).toContain("example: unavailable (auth_required)")
  await first.enroll("accounts=[]")
  expect((await first.run(["refresh"], mock)).exit).toBe(0)
  expect(JSON.parse(await readFile(first.file, "utf8")).accounts).toEqual([])
})

test("a forbidden usage endpoint does not prove that the account needs sign-in", async () => {
  await using box = await sandbox()
  const folder = join(box.home, "opencode")
  await mkdir(folder)
  const file = join(folder, "auth.json")
  await writeFile(file, JSON.stringify({ "opencode-go": { key: crypto.randomUUID() } }))
  await box.enroll(`[[accounts]]
id="example"
provider="opencode-go"
login={store="file",path=${JSON.stringify(file)}}`)
  const mock = join(box.home, "network.ts")
  for (const [status, code] of [[401, "auth_required"], [403, "auth_unverified"]] as const) {
    await writeFile(mock, `globalThis.fetch=async()=>new Response(null,{status:${status}})`)
    expect((await box.run(["refresh"], mock)).exit).toBe(0)
    expect(JSON.parse(await readFile(box.file, "utf8")).accounts[0].observation).toEqual({ status: "unavailable", code })
  }
})

test("refresh never retries a 429, leaks a marker, borrows stale data or collects from an invalid list", async () => {
  await using box = await sandbox()
  const marker = crypto.randomUUID()
  const config: string[] = []
  async function add(id: string, provider: string, name: string, payload: object) {
    const dir = join(box.home, id)
    await mkdir(dir)
    const file = join(dir, name)
    await writeFile(file, JSON.stringify(payload))
    config.push(`[[accounts]]
id="${id}"
provider="${provider}"
login={store="file",path=${JSON.stringify(file)}}`)
  }
  await add("one", "claude", ".credentials.json", {
    claudeAiOauth: { accessToken: "first", refreshTokenExpiresAt: Date.now() - 1 },
  })
  const pi = piLogin(marker)
  await add("two", "codex", "auth.json", { "openai-codex": pi })
  await add("opencode", "opencode-go", "auth.json", { "opencode-go": { key: "third" } })
  await add("limited", "codex", "auth.json", { tokens: { access_token: "limited" } })
  await add("opaque", "codex", "auth.json", { tokens: { access_token: "opaque" } })
  await box.enroll(config.join("\n"))
  const mock = join(box.home, "network.ts")
  const count = join(box.home, "count")
  await writeFile(mock, `
    import { appendFileSync } from "node:fs"
    const marker = ${JSON.stringify(marker)}
    globalThis.fetch = async (url, init) => {
      if (init.redirect !== "error") throw Error("redirect")
      const { hostname } = new URL(url)
      const h = init.headers
      if (h.authorization === "Bearer first" && hostname === "api.anthropic.com") {
        return Response.json({ five_hour: { utilization: 25, resets_at: "2030-02-31T12:00:00Z" } })
      }
      if (h.authorization === "Bearer third" && hostname === "opencode.ai") {
        return Response.json({ rolling: { remainingPercent: 9 } })
      }
      if (hostname !== "chatgpt.com") throw Error("host")
      if (h.authorization === "Bearer limited") {
        appendFileSync(${JSON.stringify(count)}, "1")
        return new Response(marker, { status: 429 })
      }
      const rate_limit = { primary_window: { used_percent: 60, reset_after_seconds: 900 } }
      if (h.authorization === "Bearer " + ${JSON.stringify(pi.access)} && h["ChatGPT-Account-Id"] === marker) {
        return Response.json({ rate_limit, extra: marker })
      }
      if (h.authorization === "Bearer opaque") {
        return Response.json({ rate_limit, additional_rate_limits: [{ limit_name: marker, rate_limit }] })
      }
      throw Error("unexpected login")
    }
  `)
  const result = await box.run(["refresh"], mock)
  expect(result).toEqual({ exit: 0, out: "", err: "" })
  const raw = await readFile(box.file, "utf8")
  const json = await box.run(["read", "--json"])
  const text = await box.run(["read"])
  const output = raw + json.out + json.err + text.out + text.err
  for (const privateValue of [marker, pi.access, pi.refresh]) expect(output.includes(privateValue)).toBe(false)
  const saved = JSON.parse(raw)
  expect(JSON.parse(json.out)).toEqual(saved)
  expect(saved.accounts).toHaveLength(5)
  expect(saved.accounts[0]).toMatchObject({ loginEndsInDays: 0, observation: {
    status: "fresh", windows: [{ percentLeft: 75, resetsAt: null }],
  } })
  expect(saved.accounts[1].observation.windows[0].percentLeft).toBe(40)
  expect(saved.accounts[2].observation.windows[0].percentLeft).toBe(9)
  expect(saved.accounts[3].observation.code).toBe("rate_limited")
  expect(saved.accounts[4].observation.code).toBe("auth_unverified")
  expect(await readFile(count, "utf8")).toBe("1")
  expect(text.out).toContain("75% left")
  await box.enroll(config.join("\n") + `
[[accounts]]
id="invalid"
provider="claude"
login={store="macos-keychain",config_dir="/synthetic",service="wrong"}`)
  expect((await box.run(["refresh"], mock)).exit).toBe(1)
  expect(await readFile(count, "utf8")).toBe("1")
  expect(await readFile(box.file, "utf8")).toBe(raw)
  await box.enroll(config.join("\n"))
  await writeFile(mock, 'globalThis.fetch=async()=>{throw new DOMException("timeout","TimeoutError")}')
  expect((await box.run(["refresh"], mock)).exit).toBe(0)
  const retry = JSON.parse(await readFile(box.file, "utf8"))
  expect(retry.accounts[0].observation).toEqual({ status: "unavailable", code: "timeout" })
  await rm(box.list)
  expect((await box.run(["refresh"], mock)).exit).toBe(1)
  expect(JSON.parse((await box.run(["read", "--json"])).out)).toEqual(retry)
})
