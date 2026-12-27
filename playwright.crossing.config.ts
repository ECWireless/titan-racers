import { defineConfig, devices } from "@playwright/test";

// The drive through the pipe from one course to the other, in a browser
// (tests/course-crossing-browser.spec.ts). It needs the park's river road
// open, which the build decides (NEXT_PUBLIC_RIVER_ROAD) and the standard
// specs' server leaves shut, so it has a server of its own, on another port:
// `pnpm exec playwright test -c playwright.crossing.config.ts`, with no other
// `pnpm dev` running here, as two cannot share a build folder.
export default defineConfig({
  testDir: "./tests",
  testMatch: "course-crossing-browser.spec.ts",
  workers: 1,
  reporter: "list",
  use: { ...devices["Desktop Chrome"], baseURL: "http://127.0.0.1:3874" },
  webServer: {
    command: "NEXT_PUBLIC_RIVER_ROAD=1 NEXT_PUBLIC_GAMEPLAY_TELEMETRY_ENABLED=false COREPACK_HOME=/tmp/corepack corepack pnpm dev --hostname 127.0.0.1 --port 3874",
    url: "http://127.0.0.1:3874",
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
