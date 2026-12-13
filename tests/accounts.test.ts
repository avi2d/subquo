import { expect, test } from "bun:test"
import { chmod } from "node:fs/promises"
import { sandbox } from "./process"
import { accounts } from "../src/accounts"
import { identify } from "../src/login"

test("duplicate local labels, nonprivate lists and unknown fields cannot start collection", async () => {
  await using box = await sandbox()
  const entry = '[[accounts]]\nid="example"\nprovider="codex"\nlogin={store="file",path="/synthetic/auth.json"}'
  for (const toml of [entry + "\n" + entry, entry + "\nextra=1", entry.replace("/synthetic", "relative")]) {
    await box.enroll(toml)
    expect(await accounts(box.list)).toBeUndefined()
  }
  await box.enroll(entry)
  expect((await accounts(box.list))?.length).toBe(1)
  await chmod(box.list, 0o644)
  expect(await accounts(box.list)).toBeUndefined()
})

test("neither Pi nor native Codex can shadow the other in the same file", () => {
  const tokens = { access_token: crypto.randomUUID() }
  const pi = { type: "oauth", access: crypto.randomUUID(), accountId: "example", expires: 1893456000000 }
  for (const value of [pi, null, {}, { type: "api_key" }]) {
    expect(identify("codex", JSON.stringify({ tokens, "openai-codex": value })) === undefined).toBe(true)
  }
  expect(identify("codex", JSON.stringify({ "openai-codex": pi }))?.kind).toBe("pi")
  expect(identify("codex", JSON.stringify({ tokens }))?.kind).toBe("codex")
})

test("access expiry uses JWT seconds and does not use a longer identity expiry", () => {
  const jwt = (exp: number) => "example." + Buffer.from(JSON.stringify({ exp })).toString("base64url") + ".example"
  const native = identify("codex", JSON.stringify({ tokens: {
    access_token: jwt(1893456000), id_token: jwt(1993456000), refresh_token: crypto.randomUUID(),
  } }))
  expect(native?.kind === "codex" && native.expires).toBe(1893456000000)
})

test("Claude refresh expiry in seconds does not predict an ended sign-in", () => {
  const session = identify("claude", JSON.stringify({
    claudeAiOauth: { accessToken: crypto.randomUUID(), refreshTokenExpiresAt: 1893456000 },
  }))
  expect(session?.kind === "claude" && session.loginEnd).toBeNull()
})
