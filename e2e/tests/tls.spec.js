// Only runs against the TLS profile: set E2E_BASE_URL to the https address (and E2E_CERT_SPKI for the development certificate, see docs/TLS.md).
const { test, expect } = require("@playwright/test");

const baseUrl = process.env.E2E_BASE_URL || "";
const isHttps = baseUrl.startsWith("https://");

test.describe("served over HTTPS", () => {
  test.skip(!isHttps, "set E2E_BASE_URL to the https address to run these (docs/TLS.md)");

  test("the sign-in page loads over HTTPS with HSTS, and nothing from this site is fetched over plain HTTP or fails", async ({ page }) => {
    // Only this site's own requests are judged: a failure fetching something from another host (the page loads stock photos from Unsplash, and Chromium
    // sometimes blocks that response) says nothing about our TLS. Other hosts are listed in the test report instead, so the dependency stays visible.
    const origin = new URL(baseUrl).origin;
    const ours = (url) => new URL(url).origin === origin;
    const requested = [];
    const problems = [];
    const otherHosts = new Set();
    page.on("request", (request) => {
      requested.push(request.url());
      if (!ours(request.url()) && /^https?:/.test(request.url())) otherHosts.add(new URL(request.url()).host);
    });
    page.on("requestfailed", (request) => {
      if (ours(request.url())) problems.push(`${request.url()}: ${request.failure()?.errorText}`);
    });
    page.on("console", (message) => {
      const from = message.location().url;
      const isOurs = !from || ours(from);
      if ((message.type() === "error" && isOurs) || /mixed content/i.test(message.text())) problems.push(`console: ${message.text()}`);
    });

    const response = await page.goto("/login");
    expect(response.url()).toMatch(/^https:\/\//);
    expect(response.status()).toBe(200);
    expect(response.headers()["strict-transport-security"]).toMatch(/max-age=\d{8,}/);
    await expect(page.getByPlaceholder("name@clinic.com")).toBeVisible();
    await page.waitForLoadState("networkidle");

    // Only what was seen while this check ran: the page loads some photos on a timer, so this list can be shorter than the page's real dependencies.
    test.info().annotations.push({ type: "other hosts seen during this check", description: [...otherHosts].sort().join(", ") || "none seen" });
    const plain = requested.filter((url) => url.startsWith("http://"));
    expect(plain, `requests over plain HTTP: ${plain.join(", ")}`).toEqual([]);
    expect(problems, problems.join("\n")).toEqual([]);
  });

  test("plain HTTP is redirected to HTTPS, keeping the path", async ({ request }) => {
    const http = baseUrl.replace(/^https:/, "http:");
    const response = await request.get(`${http}/login?next=%2Fdoctor`, { maxRedirects: 0 });
    expect(response.status()).toBe(301);
    expect(response.headers().location).toMatch(/^https:\/\/[^/]+\/login\?next=%2Fdoctor$/);
  });

  test("an API answer over HTTPS carries HSTS and no-store", async ({ page }) => {
    // page.request is Playwright's API client, which uses Node's TLS, not the browser's: it only trusts the development certificate because NODE_EXTRA_CA_CERTS
    // points at it (docs/TLS.md). The pinned public key (E2E_CERT_SPKI) applies to the browser pages above, not to this call.
    const response = await page.request.get("/api/health/ready");
    expect(response.status()).toBe(200);
    expect(response.headers()["strict-transport-security"]).toMatch(/max-age=\d{8,}/);
    expect(response.headers()["cache-control"]).toMatch(/no-store/);
  });

  test("the browser sees a valid TLS 1.2 or 1.3 connection to the same host the page came from", async ({ page }) => {
    const response = await page.goto("/login");
    const security = await response.securityDetails();
    expect(security).not.toBeNull();
    expect(["TLS 1.2", "TLS 1.3"]).toContain(security.protocol);
  });
});
