// Browser tests that drive the real stack (docker compose up) through the UI. See README.md.
const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./tests",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  // One worker: the tests share one database, and sign-in is rate limited (20 a quarter of an hour), so each role signs in once
  // in global-setup and every test reuses that session.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["html", { open: "never" }], ["json", { outputFile: "results.json" }]],
  use: {
    baseURL: process.env.E2E_BASE_URL || "http://localhost:5173",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    actionTimeout: 15_000,
  },
  projects: [
    { name: "desktop", testIgnore: /responsive/, use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 850 } } },
    // the report asks for desktop and tablet (NFR usability 2)
    {
      name: "tablet",
      testMatch: /responsive/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: false },
    },
  ],
});
