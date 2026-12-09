// Browser tests that drive the real stack (docker compose up) through the UI. See README.md.
const { defineConfig, devices } = require("@playwright/test");

// Running against the TLS profile (E2E_BASE_URL=https://localhost): the development certificate is self-signed, so the browser is told to trust THAT certificate only,
// by the SHA-256 of its public key, instead of ignoring certificate errors in general. See docs/TLS.md for the command that prints it.
const certSpki = process.env.E2E_CERT_SPKI;
const launchOptions = certSpki ? { args: [`--ignore-certificate-errors-spki-list=${certSpki}`] } : {};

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
    launchOptions,
  },
  projects: [
    { name: "desktop", testIgnore: /responsive|voice/, use: { ...devices["Desktop Chrome"], viewport: { width: 1366, height: 850 } } },
    // the voice assistant: Chrome answers the microphone prompt itself and feeds a fake microphone, so no real hardware is needed
    {
      name: "voice",
      testMatch: /voice/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1366, height: 850 },
        // the idle assistant drifts up and down; reduced motion holds it still so a click can land
        reducedMotion: "reduce",
        launchOptions: { args: [...(launchOptions.args || []), "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
      },
    },
    // the report asks for desktop and tablet (NFR usability 2)
    {
      name: "tablet",
      testMatch: /responsive/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 768, height: 1024 }, hasTouch: true, isMobile: false },
    },
  ],
});
