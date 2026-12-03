// POST /api/literature/ask: auth, role, validation and the hand-off to the answer service (mocked: no engine, no Claude).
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

jest.mock("../services/literatureAnswerService", () => ({ answerQuestion: jest.fn() }));

const request = require("supertest");
const app = require("../app");
const { sign } = require("../utils/jwt");
const { answerQuestion } = require("../services/literatureAnswerService");
const { AppError } = require("../utils/errors");

const doctor = { Authorization: `Bearer ${sign({ userId: 1, sid: "s1" })}` };
const receptionist = { Authorization: `Bearer ${sign({ userId: 2, sid: "s2" })}` };
const ask = (body, headers = doctor) => request(app).post("/api/literature/ask").set(headers).send(body);

beforeEach(() => answerQuestion.mockReset());

describe("POST /api/literature/ask", () => {
  test("needs a signed-in doctor", async () => {
    expect((await request(app).post("/api/literature/ask").send({ question: "amoxicillin dose" })).status).toBe(401);
    expect((await ask({ question: "amoxicillin dose" }, receptionist)).status).toBe(403);
    expect(answerQuestion).not.toHaveBeenCalled();
  });

  test("rejects a missing, short or long question and a non-boolean allowPubmed", async () => {
    for (const body of [{}, { question: "ab" }, { question: "a".repeat(501) }, { question: 42 }, { question: "amoxicillin dose", allowPubmed: "yes" }]) {
      expect((await ask(body)).status).toBe(400);
    }
    expect(answerQuestion).not.toHaveBeenCalled();
  });

  test("returns the service's answer and passes the question and the PubMed choice", async () => {
    answerQuestion.mockResolvedValue({ status: "answered", mode: "generated", summary: [], sources: [] });
    const res = await ask({ question: "  first-line treatment for otitis media  ", allowPubmed: false });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: "answered", mode: "generated" });
    expect(answerQuestion).toHaveBeenCalledWith("first-line treatment for otitis media", { allowPubmed: false });

    await ask({ question: "otitis media" });
    expect(answerQuestion).toHaveBeenLastCalledWith("otitis media", { allowPubmed: true });
  });

  test("passes the service's error status through", async () => {
    answerQuestion.mockRejectedValue(new AppError("The literature service is unreachable.", 503));
    const res = await ask({ question: "otitis media" });
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/unreachable/);
  });
});
