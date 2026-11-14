import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testIgnore: ["**/*.live.spec.ts"],
  timeout: 45_000,
  expect: {
    timeout: 12_000,
  },
  fullyParallel: true,
  retries: 0,
  reporter: [["list"]],
  webServer: {
    command: "NEXT_DIST_DIR=.next-e2e-mock NEXT_PUBLIC_API_MODE=mock npm run dev -- --port 3100",
    url: "http://127.0.0.1:3100/login",
    reuseExistingServer: !process.env.CI,
    timeout: 90_000,
  },
  use: {
    baseURL: "http://127.0.0.1:3100",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium-desktop",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
