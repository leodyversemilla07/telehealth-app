import { defineConfig, devices } from "@playwright/test"

const API_URL = process.env.API_URL || "http://localhost:3001"
const WEB_URL = process.env.WEB_URL || "http://localhost:3000"

// Set E2E_EXTERNAL_SERVERS=true when the API and web tiers are already
// running (for example a staging or production-like environment): Playwright
// then only drives the browser and never starts local servers.
const externalServers = process.env.E2E_EXTERNAL_SERVERS === "true"

// CI builds the web app before running Playwright. Local runs can opt in to
// the same production server after building, or use next dev for iteration.
const productionWeb =
  !!process.env.CI || process.env.E2E_WEB_PRODUCTION === "true"

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  reporter: "list",
  use: {
    baseURL: WEB_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: externalServers
    ? undefined
    : [
        {
          // One-shot compile + start, not `start:dev`: watch mode can restart
          // the API and drop connections in the middle of a long E2E run.
          command: "pnpm --filter api exec nest start",
          url: API_URL,
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          // E2E flows fire many API calls per page load; raise the throttle
          // window so the global 30 req/60s guard (SRS NFR-SEC-05) doesn't trip.
          env: { THROTTLE_LIMIT: "500" },
        },
        {
          command: productionWeb ? "pnpm start" : "pnpm dev",
          url: WEB_URL,
          reuseExistingServer: !productionWeb,
          timeout: 120_000,
        },
      ],
})
