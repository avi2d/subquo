import { expect, test } from "bun:test"
import { readFile, stat, writeFile } from "node:fs/promises"
import { sandbox } from "./process"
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

test("rejected publication leaves the old bytes intact and releases the writer", async () => {
  await using box = await sandbox()
  await writeFile(box.file, "old")
  await expect(withWriter(box.state, () => publish(box.file, {
    version: "subquo.v1", writtenAt: "invalid", accounts: [],
  }))).rejects.toThrow()
  expect(await readFile(box.file, "utf8")).toBe("old")
  expect((await withWriter(box.state, async () => 1)).busy).toBe(false)
})
