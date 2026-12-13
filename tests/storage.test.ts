import { expect, test } from "bun:test"
import { readFile, stat, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { bundle, cli, sandbox } from "./process"
import { publish, withWriter } from "../src/storage"

test("competing writers skip work while readers see the entire prior snapshot", async () => {
  await using box = await sandbox()
  const original = { version: "subquo.v1", writtenAt: "2030-01-01T00:00:00.000Z", accounts: [] } as const
  await writeFile(box.file, JSON.stringify(original))
  const busy = await withWriter(box.state, async () => {
    const second = await withWriter(box.state, async () => { throw Error("ran concurrently") })
    expect(second).toEqual({ busy: true })
    expect(JSON.parse((await box.run(["read", "--json"])).out)).toEqual(original)
    await publish(box.file, { ...original, writtenAt: "2030-01-01T00:00:01.000Z" })
  })
  expect(busy.busy).toBe(false)
  expect((await stat(box.file)).mode & 0o777).toBe(0o600)
  expect(JSON.parse(await readFile(box.file, "utf8")).writtenAt).toBe("2030-01-01T00:00:01.000Z")
})

test("an interrupted snapshot write cannot expose a partial file or keep the writer lock", async () => {
  await using box = await sandbox()
  await box.enroll("accounts=[]")
  expect((await box.run(["refresh"])).exit).toBe(0)
  const original = await readFile(box.file, "utf8")
  const path = JSON.stringify(join(box.home, "missing", "auth.json"))
  await box.enroll(Array.from({ length: 50 }, (_, i) =>
    `[[accounts]]\nid="sample-${i}"\nprovider="codex"\nlogin={store="file",path=${path}}`).join("\n"))
  const limited = Bun.spawn([
    "/bin/bash", "-c", 'ulimit -f 1 && exec "$@"', "limited", ...cli, bundle, "refresh",
  ], { env: box.env, stdin: "ignore", stdout: "ignore", stderr: "ignore" })
  expect(await limited.exited).not.toBe(0)
  expect(await readFile(box.file, "utf8")).toBe(original)
  expect(JSON.parse((await box.run(["read", "--json"])).out)).toEqual(JSON.parse(original))
  expect((await box.run(["refresh"])).exit).toBe(0)
  expect(JSON.parse((await box.run(["read", "--json"])).out).accounts).toHaveLength(50)
})

test("rejected publication leaves the old bytes intact and releases the writer", async () => {
  await using box = await sandbox()
  await writeFile(box.file, "old")
  await expect(withWriter(box.state, () => publish(box.file, {
    version: "subquo.v1", writtenAt: "invalid", accounts: [],
  }))).rejects.toThrow()
  expect(await readFile(box.file, "utf8")).toBe("old")
  expect((await withWriter(box.state, async () => 1)).busy).toBe(false)
})
