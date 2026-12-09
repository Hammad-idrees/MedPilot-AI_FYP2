// POST /api/voice/token: auth, role, missing key and the locked single-use token (Gemini SDK mocked: no real call).
process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";

const users = {
  s1: { id: 1, role: "DOCTOR", email: "d@t.io" },
  s2: { id: 2, role: "RECEPTIONIST", email: "r@t.io" },
};

jest.mock("../utils/prisma", () => ({
  session: {
    findUnique: jest.fn(async ({ where }) =>
      users[where.id] ? { id: where.id, userId: users[where.id].id, revokedAt: null, user: users[where.id] } : null,
    ),
  },
  auditLog: { create: jest.fn(async () => ({})) },
}));

const mockCreate = jest.fn();
jest.mock("@google/genai", () => ({ GoogleGenAI: jest.fn(() => ({ authTokens: { create: mockCreate } })) }));

const request = require("supertest");
const app = require("../app");
const { sign } = require("../utils/jwt");

const doctor = { Authorization: `Bearer ${sign({ userId: 1, sid: "s1" })}` };
const receptionist = { Authorization: `Bearer ${sign({ userId: 2, sid: "s2" })}` };
const ask = (headers = doctor) => request(app).post("/api/voice/token").set(headers);

beforeEach(() => {
  mockCreate.mockReset();
  process.env.GEMINI_API_KEY = "test-key";
});

describe("POST /api/voice/token", () => {
  test("needs a signed-in doctor", async () => {
    expect((await request(app).post("/api/voice/token")).status).toBe(401);
    expect((await ask(receptionist)).status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  test("says it is not configured without a key", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await ask();
    expect(res.status).toBe(503);
    expect(JSON.stringify(res.body)).toMatch(/GEMINI_API_KEY/);
  });

  test("returns a single-use token locked to the model and tools, never the key", async () => {
    mockCreate.mockResolvedValue({ name: "auth_tokens/abc" });
    const res = await ask();
    expect(res.status).toBe(200);
    expect(res.body.token).toBe("auth_tokens/abc");
    expect(JSON.stringify(res.body)).not.toContain("test-key");
    const { config } = mockCreate.mock.calls[0][0];
    expect(config.uses).toBe(1);
    expect(config.liveConnectConstraints.model).toBe(res.body.model);
    const names = config.liveConnectConstraints.config.tools[0].functionDeclarations.map((t) => t.name);
    expect(names).toEqual(["morning_round", "open_priority_patient", "patient_briefing", "check_medication", "run_diagnosis", "record_vitals", "assess_risk", "start_interview", "answer_interview", "finish_interview"]);
  });

  test("a failure at Google is reported without its details", async () => {
    mockCreate.mockRejectedValue(new Error("secret detail test-key"));
    const res = await ask();
    expect(res.status).toBe(502);
    expect(JSON.stringify(res.body)).not.toContain("secret detail");
  });
});
