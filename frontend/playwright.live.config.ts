import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  testMatch: ["**/*.live.spec.ts"],
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  webServer: [
    {
      command:
        "../backend/.venv/bin/python -m ragapp.testing.live_e2e_server --host 127.0.0.1 --port 8108",
      url: "http://127.0.0.1:8108/api/health",
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command:
        "NEXT_DIST_DIR=.next-e2e-live BACKEND_URL=http://127.0.0.1:8108 NEXT_PUBLIC_API_MODE=live npm run dev -- --port 3101",
      url: "http://127.0.0.1:3101/login",
      reuseExistingServer: !process.env.CI,
      timeout: 90_000,
    },
  ],
  use: {
    baseURL: "http://127.0.0.1:3101",
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium-live-fullstack",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
  ],
});
