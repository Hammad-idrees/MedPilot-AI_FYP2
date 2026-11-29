const request = require("supertest");

// Health endpoints used by container healthchecks and the uptime probe. No database is needed: the Prisma query is replaced.

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://nobody:nothing@localhost:1/medpilot_test";
process.env.RATE_LIMIT_IN_TEST = "true";
process.env.API_RATE_LIMIT = "2";
process.env.HEALTH_CACHE_MS = "0";

const prisma = require("../utils/prisma");
const app = require("../app");
const { buildAuditEntry } = require("../utils/auditEntry");
const { __resetForTests } = require("../services/healthService");

afterEach(() => __resetForTests());

describe("GET /api/health (liveness)", () => {
  test("answers 200 without signing in, with the existing message and a timestamp", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toMatch(/MedPilot AI Backend is running/);
    expect(new Date(res.body.timestamp).toString()).not.toBe("Invalid Date");
  });

  test("does not touch the database, so a database outage cannot make the process look dead", async () => {
    const spy = jest.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("down"));
    expect((await request(app).get("/api/health")).status).toBe(200);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("GET /api/health/ready (readiness)", () => {
  let spy;
  afterEach(() => {
    spy?.mockRestore();
    delete process.env.HEALTH_DB_TIMEOUT_MS;
  });

  test("200 when the database answers, with only status, checks and a timestamp", async () => {
    spy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([{ "?column?": 1 }]);
    const res = await request(app).get("/api/health/ready");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "ready", checks: { database: "up" } });
    expect(Object.keys(res.body).sort()).toEqual(["checks", "status", "timestamp"]);
  });

  test("503 when the database query fails, and the error text is not exposed", async () => {
    spy = jest.spyOn(prisma, "$queryRaw").mockRejectedValue(new Error("password authentication failed for user medpilot at db:5432"));
    const res = await request(app).get("/api/health/ready");
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: "not_ready", checks: { database: "down" } });
    expect(JSON.stringify(res.body)).not.toMatch(/password|medpilot|5432/);
  });

  test("503 when the database does not answer in time, instead of hanging the probe", async () => {
    process.env.HEALTH_DB_TIMEOUT_MS = "50";
    spy = jest.spyOn(prisma, "$queryRaw").mockReturnValue(new Promise(() => {}));
    const started = Date.now();
    const res = await request(app).get("/api/health/ready");
    expect(res.status).toBe(503);
    expect(res.body.checks.database).toBe("down");
    expect(Date.now() - started).toBeLessThan(1500);
  });

  test("a recovered database makes it ready again (no stuck state)", async () => {
    spy = jest.spyOn(prisma, "$queryRaw").mockRejectedValueOnce(new Error("blip")).mockResolvedValue([1]);
    expect((await request(app).get("/api/health/ready")).status).toBe(503);
    expect((await request(app).get("/api/health/ready")).status).toBe(200);
  });

  test("is never cached by a proxy or browser", async () => {
    spy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([1]);
    expect((await request(app).get("/api/health/ready")).headers["cache-control"]).toMatch(/no-store/);
    expect((await request(app).get("/api/health")).headers["cache-control"]).toMatch(/no-store/);
  });

  test("calls no AI or OCR service: an optional service being down cannot make the system not ready", async () => {
    spy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([1]);
    const fetchSpy = jest.spyOn(global, "fetch").mockRejectedValue(new Error("service down"));
    expect((await request(app).get("/api/health/ready")).status).toBe(200);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});

describe("health routes are outside the rate limit and the audit trail", () => {
  test("a monitor polling often is never throttled, even after the API limit (2 here) is used up on another route", async () => {
    const spy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([1]);
    for (let i = 0; i < 2; i += 1) await request(app).get("/api/patients");
    expect((await request(app).get("/api/patients")).status).toBe(429);
    for (let i = 0; i < 6; i += 1) {
      expect((await request(app).get("/api/health")).status).toBe(200);
      expect((await request(app).get("/api/health/ready")).status).toBe(200);
    }
    spy.mockRestore();
  });

  test("neither health route is written to the audit log", () => {
    const base = { method: "GET", body: {}, status: 200, user: null, ip: "127.0.0.1", userAgent: "probe" };
    expect(buildAuditEntry({ ...base, originalUrl: "/api/health", routePath: "/api/health" })).toBeNull();
    expect(buildAuditEntry({ ...base, originalUrl: "/api/health/ready", routePath: "/api/health/ready" })).toBeNull();
    expect(buildAuditEntry({ ...base, originalUrl: "/api/health/ready", routePath: "/ready" })).toBeNull();
  });
});
