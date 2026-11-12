// `as(role)` gives a page that is already signed in as that role.
//
// Signing in is rate limited (20 a quarter of an hour), and Playwright restarts its worker after a failed test, so a session is kept
// in a browser context for the worker's lifetime AND its latest state (the app rotates its tokens as it runs) is written to .auth/
// after every test. A later worker, or the next run, picks that state up and only signs in again when the saved session no longer
// works. Tests that end a session on purpose (logout, token tampering) use `freshLogin` and never touch the shared one.
const base = require("@playwright/test");
const fs = require("node:fs");
const path = require("node:path");
const { credentialsFor } = require("./roles");

const AUTH_DIR = path.join(__dirname, "..", ".auth");
const files = (key) => ({ state: path.join(AUTH_DIR, `${key}.json`), meta: path.join(AUTH_DIR, `${key}.meta.json`) });

async function uiLogin(page, role) {
  const { email, password } = credentialsFor(role);
  await page.goto("/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign In" }).click();
  try {
    await page.waitForFunction(() => !document.body.innerText.includes("Welcome back"), null, { timeout: 30_000 });
  } catch (error) {
    const shown = await page.locator("body").innerText().catch(() => "");
    const limited = /too many/i.test(shown);
    throw new Error(`Signing in as ${role} did not complete${limited ? " (the login rate limit is exhausted: restart the backend container or wait 15 minutes)" : ""}`);
  }
  return new URL(page.url()).pathname;
}

async function openSession(browser, options, role, key) {
  const { state, meta } = files(key);
  if (fs.existsSync(state) && fs.existsSync(meta)) {
    const context = await browser.newContext({ ...options, storageState: state });
    const page = await context.newPage();
    const landing = JSON.parse(fs.readFileSync(meta, "utf8")).landing;
    await page.goto(landing);
    await page.waitForLoadState("networkidle").catch(() => {});
    const stillIn = !new URL(page.url()).pathname.includes("login");
    await page.close();
    if (stillIn) return { context, landing };
    await context.close();
  }
  const context = await browser.newContext(options);
  const page = await context.newPage();
  const landing = await uiLogin(page, role);
  await page.close();
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  fs.writeFileSync(meta, JSON.stringify({ landing }));
  return { context, landing };
}

const test = base.test.extend({
  // key -> { context, landing }, created on first use and closed when the worker ends
  sessions: [
    async ({}, use) => {
      const sessions = new Map();
      await use(sessions);
      for (const { context } of sessions.values()) await context.close().catch(() => {});
    },
    { scope: "worker" },
  ],

  as: async ({ browser, baseURL, viewport, hasTouch, sessions }, use) => {
    const opened = [];
    await use(async (role) => {
      const key = `${role}-${viewport?.width}`;
      if (!sessions.has(key)) sessions.set(key, await openSession(browser, { baseURL, viewport, hasTouch }, role, key));
      const page = await sessions.get(key).context.newPage();
      opened.push({ page, key });
      return page;
    });
    for (const { page, key } of opened) {
      await page.close().catch(() => {});
      // keep the latest (rotated) tokens for the next worker or run
      await sessions.get(key).context.storageState({ path: files(key).state }).catch(() => {});
    }
  },

  landingOf: async ({ as, sessions, viewport }, use) => {
    await use(async (role) => {
      await (await as(role)).close();
      return sessions.get(`${role}-${viewport?.width}`).landing;
    });
  },

  freshLogin: async ({ browser, baseURL, viewport }, use) => {
    const contexts = [];
    await use(async (role) => {
      const context = await browser.newContext({ baseURL, viewport });
      contexts.push(context);
      const page = await context.newPage();
      await uiLogin(page, role);
      return page;
    });
    for (const context of contexts) await context.close();
  },
});

module.exports = { test, expect: base.expect, uiLogin };
