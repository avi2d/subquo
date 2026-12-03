import { defineConfig } from "@avi2dg/checks/config";

export default defineConfig({
  workflows: {
    releaseAssets: true,
    platformPackages: { binary: "subquo", platforms: ["darwin-arm64", "linux-x64"] },
  },
  test: {
    extraLocalFiles: ["tests/e2e/release-assets.test.ts"],
  },
});
