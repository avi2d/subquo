import { defineConfig } from "@avi2dg/checks/config"

export default defineConfig({
  workflows: {
    platformPackages: { binary: "subquo", platforms: ["darwin-arm64", "linux-x64"] },
  },
})
