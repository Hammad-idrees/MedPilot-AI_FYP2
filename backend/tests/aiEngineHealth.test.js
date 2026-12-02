process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";

jest.mock("../utils/prisma", () => ({
  session: {
    findUnique: jest.fn(async ({ where }) =>
      where.id === "s1"
        ? { id: "s1", userId: 1, revokedAt: null, user: { id: 1, role: "DOCTOR", email: "d@t.io" } }
        : null,
    ),
  },
  auditLog: { create: jest.fn(async () => ({})) },
}));

const request = require("supertest");
const app = require("../app");
const { sign } = require("../utils/jwt");

const auth = { Authorization: `Bearer ${sign({ userId: 1, sid: "s1" })}` };
const realFetch = global.fetch;

afterEach(() => {
  global.fetch = realFetch;
  delete process.env.AI_ENGINE_URL;
  delete process.env.DIAGNOSIS_PROVIDER;
});

describe("GET /api/ai-engine/health", () => {
  test("requires authentication", async () => {
    expect((await request(app).get("/api/ai-engine/health")).status).toBe(401);
  });

  // The external-engine tests opt in with DIAGNOSIS_PROVIDER=external: the local model is the default and there is no fallback.
  beforeEach(() => {
    process.env.DIAGNOSIS_PROVIDER = "external";
  });

  test("reports offline when AI_ENGINE_URL is not configured", async () => {
    const res = await request(app).get("/api/ai-engine/health").set(auth);
    expect(res.status).toBe(503);
    expect(res.body.status).toBe("offline");
  });

  test("reports ok and forwards upstream fields when the engine answers", async () => {
    process.env.AI_ENGINE_URL = "http://engine.test/";
    global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ model: "m1" }) }));

    const res = await request(app).get("/api/ai-engine/health").set(auth);

    expect(res.body).toEqual({ model: "m1", status: "ok" });
    expect(global.fetch.mock.calls[0][0]).toBe("http://engine.test/health");
  });

  test("an upstream error status is degraded, not online", async () => {
    process.env.AI_ENGINE_URL = "http://engine.test";
    global.fetch = jest.fn(async () => ({ ok: false, status: 500 }));

    const res = await request(app).get("/api/ai-engine/health").set(auth);
    expect(res.status).toBe(502);
    expect(res.body.status).toBe("degraded");
  });

  test("a network failure is offline", async () => {
    process.env.AI_ENGINE_URL = "http://engine.test";
    global.fetch = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });

    const res = await request(app).get("/api/ai-engine/health").set(auth);
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: "offline", detail: "Unreachable" });
  });

  test("DIAGNOSIS_PROVIDER=anthropic without a key reports offline and calls nothing", async () => {
    process.env.DIAGNOSIS_PROVIDER = "anthropic";
    process.env.AI_ENGINE_URL = "http://engine.test";
    global.fetch = jest.fn();
    const res = await request(app).get("/api/ai-engine/health").set(auth);
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: "offline", provider: "anthropic", detail: "ANTHROPIC_API_KEY is not set" });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  describe("by default the local statistical model is checked", () => {
    beforeEach(() => {
      delete process.env.DIAGNOSIS_PROVIDER;
    });
    afterEach(() => {
      delete process.env.RISK_ENGINE_URL;
    });

    test("offline when the model service is not configured, and the external engine is never called", async () => {
      process.env.AI_ENGINE_URL = "http://engine.test";
      global.fetch = jest.fn();
      const res = await request(app).get("/api/ai-engine/health").set(auth);
      expect(res.status).toBe(503);
      expect(res.body).toMatchObject({ status: "offline", provider: "statistical-model" });
      expect(global.fetch).not.toHaveBeenCalled();
    });

    test("ok with the model version when the diagnosis model is loaded", async () => {
      process.env.RISK_ENGINE_URL = "http://risk.test";
      global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ diagnosisModel: { ready: true, version: "2026-11-13-abc" } }) }));
      const res = await request(app).get("/api/ai-engine/health").set(auth);
      expect(res.status).toBe(200);
      expect(res.body).toEqual({ status: "ok", provider: "statistical-model", model: "2026-11-13-abc" });
      expect(global.fetch.mock.calls[0][0]).toBe("http://risk.test/health");
    });

    test("degraded when the service runs but the diagnosis model is not loaded", async () => {
      process.env.RISK_ENGINE_URL = "http://risk.test";
      global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ diagnosisModel: { ready: false } }) }));
      const res = await request(app).get("/api/ai-engine/health").set(auth);
      expect(res.status).toBe(503);
      expect(res.body.status).toBe("degraded");
    });
  });
});

describe("diagnosis provider selection", () => {
  const { diagnosisProvider } = require("../services/clinicalDecisionSupportService");
  afterEach(() => {
    delete process.env.DIAGNOSIS_PROVIDER;
    delete process.env.ANTHROPIC_API_KEY;
  });

  test("the local statistical model is the default, with or without an AI key", () => {
    process.env.AI_ENGINE_URL = "http://engine.test";
    expect(diagnosisProvider()).toBe("local");
    process.env.ANTHROPIC_API_KEY = "sk-ant-test";
    expect(diagnosisProvider()).toBe("local");
  });

  test("only an explicit setting selects Claude alone or the external engine", () => {
    process.env.DIAGNOSIS_PROVIDER = " External ";
    expect(diagnosisProvider()).toBe("external");
    process.env.DIAGNOSIS_PROVIDER = "anthropic";
    expect(diagnosisProvider()).toBe("anthropic");
    process.env.DIAGNOSIS_PROVIDER = "something-else";
    expect(diagnosisProvider()).toBe("local");
  });
});
