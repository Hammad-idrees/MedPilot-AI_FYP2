// POST /api/clinical-support/neural-diagnosis and POST /api/predictive/neural-risk: auth, roles, validation, the
// de-identified hand-off to the ai-engine, field sanitising and degraded mode. The ai-engine is stubbed (global fetch).
process.env.JWT_SECRET = "test-secret";
process.env.CLIENT_URL = "http://localhost:5173";
process.env.RISK_ENGINE_URL = "http://engine.test";
process.env.RISK_ENGINE_API_KEY = "engine-secret";

const users = {
  s1: { id: 1, role: "DOCTOR", email: "d@t.io" },
  s2: { id: 2, role: "RECEPTIONIST", email: "r@t.io" },
  s3: { id: 3, role: "NURSE", email: "n@t.io" },
};

jest.mock("../utils/prisma", () => ({
  session: {
    findUnique: jest.fn(async ({ where }) =>
      users[where.id] ? { id: where.id, userId: users[where.id].id, revokedAt: null, user: users[where.id] } : null,
    ),
  },
  auditLog: { create: jest.fn(async () => ({})) },
}));

const request = require("supertest");
const app = require("../app");
const prisma = require("../utils/prisma");
const { sign } = require("../utils/jwt");

const as = (sid, userId) => ({ Authorization: `Bearer ${sign({ userId, sid })}` });
const doctor = as("s1", 1);
const receptionist = as("s2", 2);
const nurse = as("s3", 3);

const DIAG_URL = "/api/clinical-support/neural-diagnosis";
const RISK_URL = "/api/predictive/neural-risk";
const diagBody = { age: 34, sex: "FEMALE", initialComplaint: "E_91", answers: { "E_54_@_V_161": true, E_55: false } };

const ENGINE_DIAG = {
  probabilities: {
    top: [{ disease: "URTI", probability: 0.6, severity: 5, secret: "x" }],
    all: { URTI: 0.6, Influenza: 0.4, Bad: "nan" },
  },
  differential: { alpha: 0.1, method: "class-conditional split conformal", list: [{ disease: "URTI", probability: 0.6, severity: 5 }], size: 1, alwaysListed: ["Bronchiolitis"] },
  ensembleDisagreement: 0.02,
  nextQuestion: { code: "E_201", question: "Do you have a cough?", value: null, method: "greedy_expected_information_gain", extra: "dropped" },
  stopReason: "continue",
  questionsAnswered: 2,
  model: { networks: 3, tau: 0.9, qMax: 30, temperature: 1.5 },
  patientName: "leaked",
};
const head = (p) => ({ probability: p, conformalSet: ["present", "bogus"], conformalAlpha: 0.1, inputsUsed: ["age", "nonsense"], inputsImputed: ["bmi"] });
const ENGINE_RISK = {
  heads: { diabetes: head(0.2), heart: head(0.05), kidney: head(0.3) },
  statement: "Screening scores for PREVALENT disease.",
  model: { type: "monotone", trainedOn: "NHANES", imputation: "median", nCalibration: { diabetes: 1 } },
};

const realFetch = global.fetch;
const engine = (status, body) => jest.fn(async () => ({ status, ok: status < 400, json: async () => body }));
afterEach(() => {
  global.fetch = realFetch;
  prisma.auditLog.create.mockClear();
});

describe("POST /api/clinical-support/neural-diagnosis", () => {
  test("needs a signed-in doctor", async () => {
    global.fetch = engine(200, ENGINE_DIAG);
    expect((await request(app).post(DIAG_URL).send(diagBody)).status).toBe(401);
    expect((await request(app).post(DIAG_URL).set(receptionist).send(diagBody)).status).toBe(403);
    expect((await request(app).post(DIAG_URL).set(nurse).send(diagBody)).status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test.each([
    [{ ...diagBody, name: "Ayesha Khan" }],
    [{ ...diagBody, cnic: "35202-1234567-1" }],
    [{ ...diagBody, patientId: 9 }],
    [{ ...diagBody, dateOfBirth: "1990-01-01" }],
    [{ ...diagBody, age: 200 }],
    [{ ...diagBody, sex: "OTHER" }],
    [{ ...diagBody, initialComplaint: "fever" }],
    [{ ...diagBody, answers: { E_91: "yes" } }],
    [{ ...diagBody, answers: { "not a code": true } }],
    [{ sex: "FEMALE", initialComplaint: "E_91" }],
  ])("refuses identifiers and bad input without calling the engine: %j", async (body) => {
    global.fetch = engine(200, ENGINE_DIAG);
    expect((await request(app).post(DIAG_URL).set(doctor).send(body)).status).toBe(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("sends only de-identified input with the engine key and returns known fields only", async () => {
    global.fetch = engine(200, ENGINE_DIAG);
    const res = await request(app).post(DIAG_URL).set(doctor).send(diagBody);
    expect(res.status).toBe(200);
    const [url, init] = global.fetch.mock.calls[0];
    expect(url).toBe("http://engine.test/predict/neural-diagnosis");
    expect(init.headers["X-Engine-Key"]).toBe("engine-secret");
    expect(JSON.parse(init.body)).toEqual({ age: 34, sex: "FEMALE", initialComplaint: "E_91", answers: diagBody.answers });
    const r = res.body.result;
    expect(r.probabilities.top[0]).toEqual({ disease: "URTI", probability: 0.6, severity: 5 });
    expect(r.probabilities.all).toEqual({ URTI: 0.6, Influenza: 0.4 });
    expect(r.differential.list).toHaveLength(1);
    expect(r.nextQuestion).toEqual({ code: "E_201", question: "Do you have a cough?", value: null, method: "greedy_expected_information_gain" });
    expect(JSON.stringify(res.body)).not.toMatch(/leaked|dropped|secret/);
  });

  test("is written to the audit trail", async () => {
    global.fetch = engine(200, ENGINE_DIAG);
    await request(app).post(DIAG_URL).set(doctor).send(diagBody);
    await new Promise((resolve) => setImmediate(resolve));
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    const entry = prisma.auditLog.create.mock.calls[0][0].data;
    expect(entry.route).toMatch(/neural-diagnosis/);
    expect(JSON.stringify(entry)).not.toMatch(/E_91|FEMALE|34/);
  });

  test("degraded mode: 503 with a clear message when the engine is down, unloaded or answers wrongly", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    let res = await request(app).post(DIAG_URL).set(doctor).send(diagBody);
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ available: false });
    expect(res.body.message).toMatch(/unreachable/);

    global.fetch = engine(503, { detail: "missing" });
    res = await request(app).post(DIAG_URL).set(doctor).send(diagBody);
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/not loaded/);

    global.fetch = engine(200, { nonsense: true });
    res = await request(app).post(DIAG_URL).set(doctor).send(diagBody);
    expect(res.status).toBe(503);
    expect(res.body.message).toMatch(/unexpected response/);
  });
});

describe("POST /api/predictive/neural-risk", () => {
  test("needs a signed-in doctor or nurse", async () => {
    global.fetch = engine(200, ENGINE_RISK);
    expect((await request(app).post(RISK_URL).send({})).status).toBe(401);
    expect((await request(app).post(RISK_URL).set(receptionist).send({})).status).toBe(403);
    expect(global.fetch).not.toHaveBeenCalled();
    expect((await request(app).post(RISK_URL).set(nurse).send({ age: 50 })).status).toBe(200);
  });

  test.each([
    [{ name: "Ayesha Khan" }],
    [{ patientId: 4 }],
    [{ phone: "0300" }],
    [{ age: 12 }],
    [{ systolicBp: 999 }],
    [{ hba1c: "high" }],
    [{ sex: "OTHER" }],
  ])("refuses identifiers and out-of-range input: %j", async (body) => {
    global.fetch = engine(200, ENGINE_RISK);
    expect((await request(app).post(RISK_URL).set(doctor).send(body)).status).toBe(400);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("every measurement is optional; forwards the measurements and returns known fields only", async () => {
    global.fetch = engine(200, ENGINE_RISK);
    let res = await request(app).post(RISK_URL).set(doctor).send({});
    expect(res.status).toBe(200);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({});

    res = await request(app).post(RISK_URL).set(doctor).send({ age: 61, sex: "male", systolicBp: "148", hdl: 38 });
    expect(JSON.parse(global.fetch.mock.calls[1][1].body)).toEqual({ age: 61, sex: "male", systolicBp: 148, hdl: 38 });
    expect(global.fetch.mock.calls[1][0]).toBe("http://engine.test/predict/neural-risk");
    const heads = res.body.result.heads;
    expect(Object.keys(heads)).toEqual(["diabetes", "heart", "kidney"]);
    expect(heads.diabetes.conformalSet).toEqual(["present"]);
    expect(heads.diabetes.inputsUsed).toEqual(["age"]);
    expect(res.body.result.statement).toMatch(/PREVALENT/);
    expect(res.body.result.model.nCalibration).toBeUndefined();
  });

  test("is written to the audit trail", async () => {
    global.fetch = engine(200, ENGINE_RISK);
    await request(app).post(RISK_URL).set(doctor).send({ age: 61 });
    await new Promise((resolve) => setImmediate(resolve));
    expect(prisma.auditLog.create).toHaveBeenCalledTimes(1);
    expect(prisma.auditLog.create.mock.calls[0][0].data.route).toMatch(/neural-risk/);
  });

  test("degraded mode: 503 with a clear message", async () => {
    global.fetch = engine(503, {});
    const res = await request(app).post(RISK_URL).set(doctor).send({ age: 61 });
    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ available: false });
    expect(res.body.message).toMatch(/neural risk model is not loaded/);
    global.fetch = engine(200, { heads: { diabetes: head(0.2) } });
    expect((await request(app).post(RISK_URL).set(doctor).send({})).status).toBe(503);
  });
});
