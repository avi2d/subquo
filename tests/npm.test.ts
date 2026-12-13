import { $ } from "bun"
import { expect, test } from "bun:test"
import { copyFile, mkdir, symlink, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { bin, name, version } from "../package.json"
import { executable, sandbox } from "./process"

test("the npm command runs the versioned binary without Bun and preserves a failed read", async () => {
  await using box = await sandbox()
  const dependency = `${name}-${process.platform}-${process.arch}`
  const platform = join(box.home, "node_modules", dependency)
  const command = join(box.home, bin.subquo)
  await mkdir(platform, { recursive: true })
  await mkdir(join(box.home, "scripts"))
  await copyFile(bin.subquo, command)
  await writeFile(join(box.home, "package.json"), JSON.stringify({
    name, version, optionalDependencies: { [dependency]: version },
  }))
  await symlink(resolve(executable), join(platform, `subquo-${version}`))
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
