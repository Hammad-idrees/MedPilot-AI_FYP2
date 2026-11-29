const request = require("supertest");

// Fixes from the independent review of the readiness route: a flood of probes must not be able to hold the database pool, a hung query must not pile
// up, and a down database must not fill the log. The Prisma query is replaced, so no database is needed.

process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.DATABASE_URL = process.env.DATABASE_URL || "postgresql://nobody:nothing@localhost:1/medpilot_test";

const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const app = require("../app");
const { __resetForTests } = require("../services/healthService");

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const ready = () => request(app).get("/api/health/ready");

let querySpy;
let warnSpy;

beforeEach(() => {
  __resetForTests();
  process.env.HEALTH_CACHE_MS = "1000";
  delete process.env.HEALTH_DB_TIMEOUT_MS;
  warnSpy = jest.spyOn(logger, "warn").mockImplementation(() => {});
});
afterEach(() => {
  querySpy?.mockRestore();
  warnSpy.mockRestore();
  delete process.env.HEALTH_CACHE_MS;
  delete process.env.HEALTH_DB_TIMEOUT_MS;
});

describe("one database query serves many probes", () => {
  test("20 requests at the same moment run ONE query, so a flood cannot hold the connection pool", async () => {
    querySpy = jest.spyOn(prisma, "$queryRaw").mockImplementation(() => wait(40).then(() => [1]));
    const responses = await Promise.all(Array.from({ length: 20 }, () => ready()));
    expect(responses.every((r) => r.status === 200)).toBe(true);
    expect(querySpy).toHaveBeenCalledTimes(1);
  });

  test("a second request within a second is answered from the last result, and one after that runs a new query", async () => {
    process.env.HEALTH_CACHE_MS = "60";
    querySpy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([1]);
    await ready();
    await ready();
    expect(querySpy).toHaveBeenCalledTimes(1);
    await wait(90);
    await ready();
    expect(querySpy).toHaveBeenCalledTimes(2);
  });

  test("the cache never outlives its time: a database that fails is reported as soon as the cache expires", async () => {
    process.env.HEALTH_CACHE_MS = "50";
    querySpy = jest.spyOn(prisma, "$queryRaw").mockResolvedValueOnce([1]).mockRejectedValue(new Error("gone"));
    expect((await ready()).status).toBe(200);
    await wait(80);
    expect((await ready()).status).toBe(503);
  });
});

describe("a hung query does not pile up", () => {
  test("while one query is still unanswered no second query is started, and a new one runs after it settles", async () => {
    process.env.HEALTH_CACHE_MS = "0";
    process.env.HEALTH_DB_TIMEOUT_MS = "40";
    let release;
    const hung = new Promise((resolve) => (release = resolve));
    querySpy = jest.spyOn(prisma, "$queryRaw").mockReturnValueOnce(hung).mockResolvedValue([1]);

    expect((await ready()).status).toBe(503); // timed out
    expect((await ready()).status).toBe(503); // still waiting on the first: no new query
    expect(querySpy).toHaveBeenCalledTimes(1);

    release([1]);
    await wait(10);
    expect((await ready()).status).toBe(200);
    expect(querySpy).toHaveBeenCalledTimes(2);
  });
});

describe("what is exposed and logged", () => {
  test("the readiness answer carries no uptime or other detail", async () => {
    querySpy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([1]);
    const res = await ready();
    expect(Object.keys(res.body).sort()).toEqual(["checks", "status", "timestamp"]);
  });

  test("a down database is logged once, not on every probe", async () => {
    process.env.HEALTH_CACHE_MS = "0";
    querySpy = jest.spyOn(prisma, "$queryRaw").mockRejectedValue(Object.assign(new Error("connect to 10.1.2.3:5432 refused"), { code: "P1001" }));
    for (let i = 0; i < 5; i += 1) expect((await ready()).status).toBe(503);
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(warnSpy.mock.calls)).not.toMatch(/10\.1\.2\.3|5432|refused/);
    expect(JSON.stringify(warnSpy.mock.calls)).toMatch(/P1001/);
  });

  test("after a recovery the next failure is logged again", async () => {
    process.env.HEALTH_CACHE_MS = "0";
    querySpy = jest
      .spyOn(prisma, "$queryRaw")
      .mockRejectedValueOnce(new Error("a"))
      .mockRejectedValueOnce(new Error("b"))
      .mockResolvedValueOnce([1])
      .mockRejectedValueOnce(new Error("c"));
    await ready();
    await ready();
    expect(warnSpy).toHaveBeenCalledTimes(1);
    await ready();
    await ready();
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  test("a query that throws at once (instead of returning a rejected promise) is reported down and does not leave the check stuck", async () => {
    process.env.HEALTH_CACHE_MS = "0";
    querySpy = jest
      .spyOn(prisma, "$queryRaw")
      .mockImplementationOnce(() => {
        throw new Error("synchronous failure");
      })
      .mockResolvedValue([1]);
    expect((await ready()).status).toBe(503);
    expect((await ready()).status).toBe(200);
    expect(querySpy).toHaveBeenCalledTimes(2);
  });

  test("HEAD works for probes that do not want a body", async () => {
    querySpy = jest.spyOn(prisma, "$queryRaw").mockResolvedValue([1]);
    const res = await request(app).head("/api/health/ready");
    expect(res.status).toBe(200);
    expect(res.text ?? "").toBe("");
  });
});
