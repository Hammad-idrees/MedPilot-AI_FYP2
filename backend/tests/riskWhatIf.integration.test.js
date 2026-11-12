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

const mlOk = (condition, probability) => ({
  condition,
  status: "ok",
  probability,
  prevalence: 0.3,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "t", cvAuc: 0.8, caveat: "c" },
});

describeDb("what-if risk scenarios (integration)", () => {
  let request;
  let prisma;
  let engineCalls;
  const realFetch = global.fetch;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const whatIf = (changes, patientId = ids.patient, who = "doctor") =>
    request.post(`/api/predictive/patients/${patientId}/what-if`).set(auth(who)).send({ changes });

  // the stub scores lower when glucose is lower, so a scenario with glucose controlled shows an improvement
  const glucoseSensitiveEngine = () => {
    engineCalls = [];
    global.fetch = jest.fn(async (_url, init) => {
      const { features } = JSON.parse(init.body);
      engineCalls.push(features);
      const diabetes = Math.min(0.95, Math.max(0.05, (features.glucose ?? 100) / 250));
      return {
        ok: true,
        status: 200,
        json: async () => ({ modelVersion: "v1", ignoredFields: [], results: [mlOk("diabetes", diabetes), mlOk("heart", 0.4), mlOk("kidney", 0.1)] }),
      };
    });
  };

  const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "Alert","RiskAssessment","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const other = await mk({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    for (const [key, user] of [["doctor", doctor], ["other", other], ["reception", reception]]) tokens[key] = await tokenFor(prisma, user.id);

    const patient = await prisma.patient.create({
      data: {
        fullName: "Scenario Patient",
        dateOfBirth: new Date("1970-01-01"),
        gender: "MALE",
        phoneNumber: "0300",
        cnic: "35202-7-7",
        bloodGroup: "O+",
        weight: 90,
        heightCm: 175,
        createdByReceptionistId: reception.id,
        assignedDoctorId: doctor.id,
      },
    });
    ids.patient = patient.id;
    await prisma.vitals.create({ data: { patientId: patient.id, recordedById: doctor.id, systolicBp: 150, diastolicBp: 95, glucoseMgDl: 200 } });
  });

  beforeEach(() => {
    process.env.RISK_ENGINE_URL = "http://risk-engine.test";
    glucoseSensitiveEngine();
  });

  afterEach(() => {
    delete process.env.RISK_ENGINE_URL;
  });

  afterAll(async () => {
    global.fetch = realFetch;
    await prisma.$disconnect();
  });

  test("scores the record as it is and with the changes, and reports the difference", async () => {
    const res = await whatIf({ glucose: 100 });

    expect(res.status).toBe(200);
    expect(res.body.available).toBe(true);
    expect(res.body.illustrative).toBe(true);
    const diabetes = res.body.conditions.find((c) => c.key === "diabetes");
    expect(diabetes.before).toBeCloseTo(0.8, 5);
    expect(diabetes.after).toBeCloseTo(0.4, 5);
    expect(diabetes.delta).toBeCloseTo(-0.4, 5);
    expect(diabetes).toMatchObject({ beforeCategory: "high", afterCategory: "medium" });
    expect(engineCalls).toHaveLength(2);
  });

  test("names each condition from the condition table, as the assessment does (the engine sends no label)", async () => {
    const res = await whatIf({ glucose: 100 });
    expect(res.body.conditions.map((c) => [c.key, c.label])).toEqual([
      ["diabetes", "Type 2 diabetes"],
      ["heart", "Heart disease"],
      ["kidney", "Chronic kidney disease"],
    ]);
  });

  test("conditions the changes do not move show a zero difference", async () => {
    const res = await whatIf({ glucose: 100 });
    expect(res.body.conditions.find((c) => c.key === "heart")).toMatchObject({ before: 0.4, after: 0.4, delta: 0 });
  });

  test("a change to height or weight flows through BMI", async () => {
    const res = await whatIf({ bmi: 22 });
    expect(res.status).toBe(200);
    expect(engineCalls[0].bmi).toBeCloseTo(29.4, 1);
    expect(engineCalls[1].bmi).toBe(22);
    expect(res.body.changes).toEqual({ bmi: 22 });
  });

  test("says when a change did not alter anything the model sees", async () => {
    const res = await whatIf({ glucose: 200 });
    expect(res.status).toBe(200);
    expect(res.body.unchanged).toEqual(["glucose"]);
  });

  test("saves nothing and raises no alerts: it is only a look", async () => {
    const before = { assessments: await prisma.riskAssessment.count(), alerts: await prisma.alert.count() };
    await whatIf({ glucose: 100 });
    expect({ assessments: await prisma.riskAssessment.count(), alerts: await prisma.alert.count() }).toEqual(before);
  });

  test("the disclaimer says it is illustrative and not a prediction of treatment effect", async () => {
    const res = await whatIf({ systolicBp: 125 });
    expect(res.body.disclaimer).toMatch(/illustrative/i);
    expect(res.body.disclaimer).toMatch(/not a (forecast|prediction)/i);
  });

  test("an unavailable engine is reported as unavailable, not as no change", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const res = await whatIf({ glucose: 100 });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ available: false, conditions: [] });
    expect(res.body.reason).toMatch(/risk engine|model service/i);
  });

  test.each([
    [{}, "nothing to change"],
    [{ glucose: "low" }, "not a number"],
    [{ glucose: 5 }, "out of range"],
    [{ glucose: null }, "null instead of a value"],
    [{ age: 30 }, "age always comes from the patient"],
    [{ nonsense: 1 }, "unknown value"],
    [{ exerciseAngina: 0.5 }, "yes/no not whole"],
  ])("rejects %p (%s)", async (changes) => {
    expect((await whatIf(changes)).status).toBe(400);
  });

  test("changes must be an object", async () => {
    const res = await request.post(`/api/predictive/patients/${ids.patient}/what-if`).set(auth("doctor")).send({ changes: [1] });
    expect(res.status).toBe(400);
    expect((await request.post(`/api/predictive/patients/${ids.patient}/what-if`).set(auth("doctor")).send({})).status).toBe(400);
  });

  test("only the assigned doctor may run it", async () => {
    expect((await whatIf({ glucose: 100 }, ids.patient, "other")).status).toBe(403);
    expect((await whatIf({ glucose: 100 }, ids.patient, "reception")).status).toBe(403);
    expect((await request.post(`/api/predictive/patients/${ids.patient}/what-if`).send({ changes: { glucose: 100 } })).status).toBe(401);
  });

  test("an unknown patient is a 404", async () => {
    expect((await whatIf({ glucose: 100 }, 999999)).status).toBe(404);
  });
});
