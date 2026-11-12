// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
const TEST_DB = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB ? describe : describe.skip;

if (TEST_DB && !/test/i.test(new URL(TEST_DB).pathname)) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'");
}
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  process.env.CLIENT_URL = "http://localhost:5173";
}

const { tokenFor } = require("./helpers/session");

const okResult = (condition) => ({
  condition,
  label: condition,
  status: "ok",
  probability: 0.2,
  prevalence: 0.3,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "t", cvAuc: 0.8, caveat: "c" },
});

describeDb("backend to risk engine authentication (integration)", () => {
  let request;
  let prisma;
  let token;
  let patientId;
  let engineCalls;
  const realFetch = global.fetch;

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "Alert","RiskAssessment","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    token = await tokenFor(prisma, doctor.id);
    patientId = (
      await prisma.patient.create({
        data: {
          fullName: "Engine Patient",
          dateOfBirth: new Date("1970-01-01"),
          gender: "MALE",
          phoneNumber: "0300",
          cnic: "35202-9-9",
          bloodGroup: "O+",
          weight: 80,
          createdByReceptionistId: reception.id,
          assignedDoctorId: doctor.id,
        },
      })
    ).id;
  });

  beforeEach(() => {
    engineCalls = [];
    process.env.RISK_ENGINE_URL = "http://risk-engine.test";
    global.fetch = jest.fn(async (url, init) => {
      engineCalls.push({ url: String(url), headers: init?.headers || {} });
      return {
        ok: true,
        status: 200,
        json: async () => ({ modelVersion: "v", ignoredFields: [], results: [okResult("diabetes"), okResult("heart"), okResult("kidney")] }),
      };
    });
  });

  afterEach(() => {
    delete process.env.RISK_ENGINE_URL;
    delete process.env.RISK_ENGINE_API_KEY;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.$disconnect();
  });

  const assess = () => request.post(`/api/predictive/patients/${patientId}/assess`).set({ Authorization: `Bearer ${token}` }).send({});

  test("sends the shared key to the engine when one is configured", async () => {
    process.env.RISK_ENGINE_API_KEY = "shared-secret-value";
    expect((await assess()).status).toBe(201);
    expect(engineCalls.length).toBeGreaterThan(0);
    for (const call of engineCalls) expect(call.headers["X-Engine-Key"]).toBe("shared-secret-value");
  });

  test("sends no key header when none is configured", async () => {
    expect((await assess()).status).toBe(201);
    for (const call of engineCalls) expect(call.headers).not.toHaveProperty("X-Engine-Key");
  });

  test("an engine that rejects the key degrades the assessment to guidelines, with a reason", async () => {
    process.env.RISK_ENGINE_API_KEY = "wrong";
    global.fetch = jest.fn(async () => ({ ok: false, status: 401, json: async () => ({ detail: "Missing or invalid engine key" }) }));
    const res = await assess();
    expect(res.status).toBe(201);
    expect(res.body.mlAvailable).toBe(false);
    expect(res.body.mlError).toMatch(/engine/i);
  });

  test("the key is never part of the response or the stored assessment", async () => {
    process.env.RISK_ENGINE_API_KEY = "shared-secret-value";
    const res = await assess();
    expect(JSON.stringify(res.body)).not.toContain("shared-secret-value");
    const rows = await prisma.riskAssessment.findMany({ where: { patientId } });
    expect(JSON.stringify(rows)).not.toContain("shared-secret-value");
  });
});
