// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// The model service is replaced by a fetch stub; the Python side has its own tests.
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

const result = (condition, probability) => ({
  condition,
  label: condition,
  status: "ok",
  probability,
  prevalence: 0.3,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "test", cvAuc: 0.8, caveat: "c" },
});

describeDb("risk assessment limits (integration)", () => {
  let request;
  let prisma;
  const realFetch = global.fetch;
  const tokens = {};
  const ids = {};
  const auth = () => ({ Authorization: `Bearer ${tokens.doctor}` });
  const assess = (patientId) => request.post(`/api/predictive/patients/${patientId}/assess`).set(auth()).send({});
  const countFor = (patientId) => prisma.riskAssessment.count({ where: { patientId } });

  const makePatient = (cnic) =>
    prisma.patient.create({
      data: {
        fullName: "Limit Patient",
        dateOfBirth: new Date("1970-01-01"),
        gender: "MALE",
        phoneNumber: "0300",
        cnic,
        bloodGroup: "O+",
        weight: 80,
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
      },
    });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "Alert","RiskAssessment","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    tokens.doctor = await tokenFor(prisma, doctor.id);
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ modelVersion: "v", ignoredFields: [], results: [result("diabetes", 0.2), result("heart", 0.2), result("kidney", 0.2)] }),
    }));
  });

  afterEach(() => {
    delete process.env.RISK_ASSESS_MIN_INTERVAL_MS;
    delete process.env.RISK_ASSESS_MAX_STORED;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.$disconnect();
  });

  test("a second assessment inside the interval is refused with 429 and saves nothing", async () => {
    process.env.RISK_ASSESS_MIN_INTERVAL_MS = "60000";
    const patient = await makePatient("35202-1-1");

    expect((await assess(patient.id)).status).toBe(201);
    const again = await assess(patient.id);

    expect(again.status).toBe(429);
    expect(again.body.message).toMatch(/wait/i);
    expect(await countFor(patient.id)).toBe(1);
  });

  test("the throttle is per patient, not per doctor", async () => {
    process.env.RISK_ASSESS_MIN_INTERVAL_MS = "60000";
    const first = await makePatient("35202-2-2");
    const second = await makePatient("35202-3-3");

    expect((await assess(first.id)).status).toBe(201);
    expect((await assess(second.id)).status).toBe(201);
  });

  test("assessments are allowed again once the interval has passed", async () => {
    process.env.RISK_ASSESS_MIN_INTERVAL_MS = "60000";
    const patient = await makePatient("35202-4-4");
    expect((await assess(patient.id)).status).toBe(201);
    await prisma.riskAssessment.updateMany({ where: { patientId: patient.id }, data: { createdAt: new Date(Date.now() - 61_000) } });

    expect((await assess(patient.id)).status).toBe(201);
  });

  test("only the newest assessments are kept", async () => {
    process.env.RISK_ASSESS_MIN_INTERVAL_MS = "0";
    process.env.RISK_ASSESS_MAX_STORED = "3";
    const patient = await makePatient("35202-5-5");

    const savedIds = [];
    for (let i = 0; i < 5; i += 1) {
      const res = await assess(patient.id);
      expect(res.status).toBe(201);
      savedIds.push(res.body.id);
    }

    const kept = await prisma.riskAssessment.findMany({ where: { patientId: patient.id }, orderBy: { id: "asc" }, select: { id: true } });
    expect(kept.map((r) => r.id)).toEqual(savedIds.slice(-3));
  });

  test("pruning one patient never touches another's history", async () => {
    process.env.RISK_ASSESS_MIN_INTERVAL_MS = "0";
    process.env.RISK_ASSESS_MAX_STORED = "1";
    const a = await makePatient("35202-6-6");
    const b = await makePatient("35202-7-7");
    await assess(b.id);
    await assess(a.id);
    await assess(a.id);

    expect(await countFor(a.id)).toBe(1);
    expect(await countFor(b.id)).toBe(1);
  });

  test("by default nothing is throttled under test, so ordinary suites are unaffected", async () => {
    const patient = await makePatient("35202-8-8");
    expect((await assess(patient.id)).status).toBe(201);
    expect((await assess(patient.id)).status).toBe(201);
  });
});
