// The test run must not depend on the developer's own backend/.env: that file holds real keys and settings
// (a time zone, an encryption key, service URLs) that change behaviour the tests rely on.
describe("test environment", () => {
  test.each([
    "APP_UTC_OFFSET_MINUTES",
    "AUDIT_RETENTION_DAYS",
    "DATA_ENCRYPTION_KEYS",
    "BLIND_INDEX_KEY",
    "RISK_ENGINE_URL",
    "RISK_ENGINE_API_KEY",
    "OCR_SERVICE_URL",
    "OCR_SERVICE_API_KEY",
    "NCBI_API_KEY",
    "NCBI_EMAIL",
    "SYSTEM_ADMIN_EMAIL",
    "SYSTEM_ADMIN_PASSWORD",
  ])("%s is not inherited from the machine or a .env file", (name) => {
    expect(process.env[name]).toBeUndefined();
  });

  test("loading the application does not pull in backend/.env", () => {
    require("../app");
    for (const name of ["APP_UTC_OFFSET_MINUTES", "DATA_ENCRYPTION_KEYS", "RISK_ENGINE_URL", "SYSTEM_ADMIN_PASSWORD"]) {
      expect(process.env[name]).toBeUndefined();
    }
  });

  test("the database named by the test run is a test database", () => {
    const url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
    if (url) expect(new URL(url).pathname).toMatch(/test/i);
  });
});
