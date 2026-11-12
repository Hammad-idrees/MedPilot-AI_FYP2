const { findConfigProblems, assertSafeConfig } = require("../utils/startupChecks");

const b64 = (byte) => Buffer.alloc(32, byte).toString("base64");
const good = {
  NODE_ENV: "production",
  JWT_SECRET: "k".repeat(48),
  SYSTEM_ADMIN_PASSWORD: "a-long-real-password",
  CLIENT_URL: "https://app.example.org",
  DATABASE_URL: "postgresql://medpilot:s3cretpw@db:5432/medpilot",
  DATA_ENCRYPTION_KEYS: `v1:${b64(1)}`,
  BLIND_INDEX_KEY: b64(2),
};

describe("findConfigProblems", () => {
  test("accepts a sound production configuration", () => {
    expect(findConfigProblems(good)).toEqual([]);
    expect(() => assertSafeConfig(good)).not.toThrow();
  });

  test("refuses placeholder and short JWT secrets in production", () => {
    expect(findConfigProblems({ ...good, JWT_SECRET: "change-me" }).join()).toMatch(/at least 32/);
    expect(findConfigProblems({ ...good, JWT_SECRET: "change-me-".repeat(6) }).join()).toMatch(/placeholder/);
    expect(findConfigProblems({ ...good, JWT_SECRET: undefined }).join()).toMatch(/JWT_SECRET/);
  });

  test("refuses a weak or placeholder admin password in production", () => {
    expect(findConfigProblems({ ...good, SYSTEM_ADMIN_PASSWORD: "change-me-too" }).join()).toMatch(/SYSTEM_ADMIN_PASSWORD/);
    expect(findConfigProblems({ ...good, SYSTEM_ADMIN_PASSWORD: "short" }).join()).toMatch(/SYSTEM_ADMIN_PASSWORD/);
  });

  test("refuses the default database credentials and a missing CORS origin in production", () => {
    expect(findConfigProblems({ ...good, DATABASE_URL: "postgresql://postgres:postgres@db/medpilot" }).join()).toMatch(/default/);
    expect(findConfigProblems({ ...good, CLIENT_URL: "" }).join()).toMatch(/CLIENT_URL/);
  });

  test("requires encryption keys in every environment", () => {
    const dev = { NODE_ENV: "development", JWT_SECRET: "x" };
    expect(findConfigProblems(dev).join()).toMatch(/DATA_ENCRYPTION_KEYS/);
    expect(findConfigProblems({ ...dev, DATA_ENCRYPTION_KEYS: `v1:${b64(1)}`, BLIND_INDEX_KEY: b64(2) })).toEqual([]);
  });

  test("does not enforce production-only rules in development", () => {
    const dev = { ...good, NODE_ENV: "development", JWT_SECRET: "change-me", SYSTEM_ADMIN_PASSWORD: "change-me-too" };
    expect(findConfigProblems(dev)).toEqual([]);
  });

  test("assertSafeConfig lists every problem in one error", () => {
    expect(() => assertSafeConfig({ NODE_ENV: "production" })).toThrow(/JWT_SECRET[\s\S]*CLIENT_URL/);
  });
});
