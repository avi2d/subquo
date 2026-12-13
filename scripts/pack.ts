import { $ } from "bun"
import { copyFile, mkdir, rm } from "node:fs/promises"
import { description, license, name, repository, version } from "../package.json"

const platforms = [
  { os: "darwin", cpu: "arm64" },
  { os: "linux", cpu: "x64", libc: ["glibc"] },
] as const
const host = platforms.find(({ os, cpu }) => os === process.platform && cpu === process.arch)
if (!host) throw Error(`Unsupported platform: ${process.platform}-${process.arch}`)

const packageName = ({ os, cpu }: typeof platforms[number]) => `${name}-${os}-${cpu}`
const metadata = { version, license, repository }
const binary = `subquo-${version}`
const platform = "dist/packages/platform"
const cli = "dist/packages/cli"

for (const directory of [platform, cli]) {
  await rm(directory, { recursive: true, force: true })
  await mkdir(directory, { recursive: true })
  await copyFile("LICENSE", `${directory}/LICENSE`)
}

await copyFile("dist/subquo", `${platform}/${binary}`)
await Bun.write(`${platform}/package.json`, JSON.stringify({
  ...metadata,
  name: packageName(host),
  os: [host.os],
  cpu: [host.cpu],
  ...("libc" in host ? { libc: host.libc } : {}),
}))

await copyFile("README.md", `${cli}/README.md`)
await copyFile("scripts/launch.cjs", `${cli}/launch.cjs`)
await Bun.write(`${cli}/package.json`, JSON.stringify({
  ...metadata,
  name,
  description,
  bin: { subquo: "launch.cjs" },
  optionalDependencies: Object.fromEntries(platforms.map(target => [packageName(target), version])),
}))

for (const directory of [platform, cli]) {
  await $`npm pack --ignore-scripts --silent`.cwd(directory)
}
