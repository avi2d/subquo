import { $ } from "bun"
import { expect, test } from "bun:test"
import { symlink } from "node:fs/promises"
import { join } from "node:path"
import { sandbox } from "./process"

test("the installed npm archives work without Bun and preserve a failed read", async () => {
  await using box = await sandbox()
  await $`npm install --prefix ${box.home} --cache ${box.home}/cache --offline --ignore-scripts --no-audit --no-fund ./dist/packages/*/*.tgz`.quiet()
  const command = join(box.home, "node_modules", ".bin", "subquo")
  const node = (await $`node -p process.execPath`.text()).trim()
  await symlink(node, join(box.home, "node"))

  const run = (...args: string[]) => $`${command} ${args}`.env(box.env).quiet().nothrow()
  const missing = await run("read", "--json")
  expect(missing.exitCode).toBe(1)
  expect(missing.stderr.toString()).toBe("No readable subquo snapshot.\n")
  await box.enroll("accounts=[]")
  expect((await run("refresh")).exitCode).toBe(0)
  const saved = await run("read", "--json")
  expect(saved.exitCode).toBe(0)
  expect(JSON.parse(saved.text())).toEqual(await Bun.file(box.file).json())
})
