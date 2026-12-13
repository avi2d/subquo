import { lstat, readFile } from "node:fs/promises"

export async function regularFile(path: string, signal?: AbortSignal) {
  if (!(await lstat(path)).isFile()) return
  return readFile(path, { encoding: "utf8", signal })
}
