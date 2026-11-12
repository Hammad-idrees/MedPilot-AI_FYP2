const { test, expect } = require("./fixtures");
const { ROLES, credentialsFor } = require("./roles");

test.describe("sign-in", () => {
  test("every role lands on its own home page after signing in", async ({ landingOf }) => {
    for (const [role, spec] of Object.entries(ROLES)) {
      expect(await landingOf(role), `${role} landing page`).toMatch(spec.home);
    }
  });

  test("the sign-in button stays off until both fields are filled, and the password can be revealed", async ({ page }) => {
    await page.goto("/login");
    const signIn = page.getByRole("button", { name: "Sign In" });
    await expect(signIn).toBeDisabled();
    await page.getByLabel("Email address").fill("doctor@demo.medpilot.local");
    await expect(signIn).toBeDisabled();
    await page.getByLabel("Password", { exact: true }).fill("not-a-real-password");
    await expect(signIn).toBeEnabled();
    const field = page.getByLabel("Password", { exact: true });
    await expect(field).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show password" }).click();
    await expect(field).toHaveAttribute("type", "text");
  });

  test("a wrong password gets one generic message that does not say which part was wrong", async ({ page }) => {
    await page.goto("/login");
    await page.getByLabel("Email address").fill("doctor@demo.medpilot.local");
    await page.getByLabel("Password", { exact: true }).fill("definitely-wrong-password");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText(/invalid email or password/i)).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    await page.getByLabel("Email address").fill("nobody@nowhere.example");
    await page.getByRole("button", { name: "Sign In" }).click();
    await expect(page.getByText(/invalid email or password/i)).toBeVisible();
  });

  test("a signed-out visitor is sent to the login page from any protected page", async ({ page }) => {
    for (const route of ["/dashboard/doctor", "/doctor/alerts", "/receptionist/patients/create", "/admin/audit-log", "/research/dataset"]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});

test.describe("sessions", () => {
  test("an expired access token is renewed silently and the page keeps working", async ({ freshLogin }) => {
    const page = await freshLogin("doctor");
    await page.goto("/dashboard/doctor");
    await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Dr\./ })).toBeVisible();

    // ruin the access token the way ageing would: the next request gets 401 and must trigger a refresh
    const keys = await page.evaluate(() => {
      const found = [];
      for (const store of [localStorage, sessionStorage]) {
        for (let i = 0; i < store.length; i += 1) {
          const key = store.key(i);
          if (/token/i.test(key) && !/refresh/i.test(key)) {
            store.setItem(key, "invalid.token.value");
            found.push(key);
          }
        }
      }
      return found;
    });
    expect(keys.length).toBeGreaterThan(0);

    const refreshed = page.waitForResponse((r) => r.url().includes("/api/auth/refresh") && r.status() === 200);
    await page.goto("/doctor/alerts");
    await refreshed;
    await expect(page.getByRole("heading", { name: "Alerts and follow-ups" })).toBeVisible();
    await expect(page).not.toHaveURL(/\/login/);
  });

  test("signing out ends the session: the old tokens no longer work", async ({ request }) => {
    const { email, password } = credentialsFor("doctor");
    const login = await request.post("/api/auth/login", { data: { email, password } });
    expect(login.ok()).toBeTruthy();
    const session = await login.json();
    const accessToken = session.accessToken || session.token;
    const refreshToken = session.refreshToken;
    expect(accessToken).toBeTruthy();

    const before = await request.get("/api/patients/my", { headers: { Authorization: `Bearer ${accessToken}` } });
    expect(before.status()).toBe(200);

    const out = await request.post("/api/auth/logout", { headers: { Authorization: `Bearer ${accessToken}` }, data: { refreshToken } });
    expect(out.status()).toBeLessThan(300);

    const after = await request.get("/api/patients/my", { headers: { Authorization: `Bearer ${accessToken}` } });
    expect(after.status()).toBe(401);
    if (refreshToken) {
      const again = await request.post("/api/auth/refresh", { data: { refreshToken } });
      expect(again.status()).toBe(401);
    }
  });

  test("the logout button in the interface returns to the login page and clears the session", async ({ freshLogin }) => {
    const page = await freshLogin("doctor");
    await page.goto("/dashboard/doctor");
    await page.getByRole("group").filter({ hasText: "Dr. Sara Ahmed" }).click();
    await page.getByRole("button", { name: /log ?out|sign ?out/i }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto("/dashboard/doctor");
    await expect(page).toHaveURL(/\/login/);
  });
});

test.describe("who may open what", () => {
  const cases = [
    { role: "receptionist", forbidden: ["/doctor/alerts", "/doctor/medication-safety", "/doctor/xray-analysis", "/admin/audit-log", "/research/dataset"] },
    { role: "doctor", forbidden: ["/receptionist/patients/create", "/receptionist/ocr", "/admin/users/create", "/admin/audit-log", "/research/dataset"] },
    { role: "student", forbidden: ["/doctor/alerts", "/receptionist/patients/create", "/admin/audit-log", "/research/dataset"] },
    { role: "researcher", forbidden: ["/doctor/alerts", "/receptionist/patients/create", "/admin/audit-log", "/demo/patients"] },
  ];

  for (const { role, forbidden } of cases) {
    test(`${role} is turned away from pages that belong to other roles`, async ({ as }) => {
      const page = await as(role);
      for (const route of forbidden) {
        await page.goto(route);
        await page.waitForLoadState("networkidle");
        const url = new URL(page.url());
        expect(url.pathname, `${role} opening ${route} ended up on ${url.pathname}`).not.toBe(route);
      }
    });
  }
});
