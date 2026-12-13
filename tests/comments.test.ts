import { $ } from "bun"
import { expect, test } from "bun:test"
import { join } from "node:path"
import { sandbox } from "./process"

const check = (cwd: string) => Bun.spawnSync([
  process.execPath, "--no-env-file", join(import.meta.dir, "../scripts/comments.ts"),
], { cwd })

test("comment lint checks unstaged edits and new files without treating a numbered step as a ticket", async () => {
  await using box = await sandbox()
  await $`git init -q`.cwd(box.home)
  const file = join(box.home, "tracked.ts")
  await Bun.write(file, "// step #2 runs first\n")
  await $`git add tracked.ts`.cwd(box.home)
  expect(check(box.home).exitCode).toBe(0)

  await Bun.write(file, "// Ticket #23\n")
  await Bun.write(join(box.home, "new file.cjs"), "// oxlint-" + "disable-next-line no-console\n")
  const result = check(box.home)
  expect(result.exitCode).toBe(1)
  expect(result.stderr.toString()).toContain('"tracked.ts":1 [record-pointer]')
  expect(result.stderr.toString()).toContain('"new file.cjs":1 [suppression]')
})

test("a later doc block cannot turn a parse failure into an ordinary finding", async () => {
  await using box = await sandbox()
  await $`git init -q`.cwd(box.home)
  await Bun.write(join(box.home, "a.ts"), "const value = ;")
  await Bun.write(join(box.home, "b.ts"), "/" + "** Not a license */")
  const result = check(box.home)
  expect(result.exitCode).toBe(2)
  expect(result.stderr.toString()).toContain('"b.ts":1 [doc-block]')
})
