import { inspectComments } from "mantis-toolkit/src/comments"
import { language } from "mantis-toolkit/src/source"
import { lstatSync } from "node:fs"

const files = Bun.spawnSync(["git", "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"])
if (!files.success) throw Error("Could not list source files.")

for (const path of files.stdout.toString().split("\0")) {
  if (!language(path) || !lstatSync(path, { throwIfNoEntry: false })?.isFile()) continue
  const text = await Bun.file(path).text()
  const report = inspectComments({ path, text }, { rules: ["suppression", "doc-block", "record-pointer"] })
  if (report.status !== "checked") {
    console.error(`${JSON.stringify(path)}: Mantis could not check this file (${report.status}).`)
    process.exitCode = 2
    continue
  }
  for (const { line, rule, fix } of report.findings) {
    console.error(`${JSON.stringify(path)}:${line} [${rule}] ${fix}`)
    if (process.exitCode !== 2) process.exitCode = 1
  }
}
