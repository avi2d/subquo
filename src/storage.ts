import { Database, SQLiteError } from "bun:sqlite"
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join } from "node:path"
import { encodeSnapshot, type Snapshot } from "./domain"

export async function withWriter<A>(directory: string, operation: () => Promise<A>) {
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const lock = new Database(join(directory, "refresh.sqlite"))
  try {
    lock.run("PRAGMA busy_timeout = 0")
    try {
      lock.run("BEGIN IMMEDIATE")
    } catch (error) {
      if (error instanceof SQLiteError && error.code === "SQLITE_BUSY") return { busy: true } as const
      throw error
    }
    return { busy: false, value: await operation() } as const
  } finally {
    lock.close()
  }
}

export async function publish(file: string, snapshot: Snapshot) {
  const json = encodeSnapshot(snapshot)
  if (json === undefined) throw Error("Invalid snapshot")
  const dir = await mkdtemp(join(dirname(file), ".publication-"))
  try {
    const temp = join(dir, "snapshot")
    await writeFile(temp, json + "\n", { mode: 0o600, flag: "wx" })
    await rename(temp, file)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
