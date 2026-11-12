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

const ENGINE_URL = "http://risk-engine.test";
const realFetch = global.fetch;

const mlOk = (condition, probability) => ({
  condition,
  label: condition,
  status: "ok",
  probability,
  prevalence: 0.35,
  drivers: [{ feature: "glucose", label: "Glucose", value: 150, contribution: 1.1, direction: "increases" }],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "test", cvAuc: 0.84, caveat: "test caveat" },
});

const { tokenFor } = require("./helpers/session");

describeDb("predictive analytics (integration)", () => {
  let request;
  let prisma;
  let engineCalls;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const stubEngine = (handler) => {
    engineCalls = [];
    global.fetch = jest.fn(async (url, init) => {
      engineCalls.push({ url, body: init?.body ? JSON.parse(init.body) : null });
      return handler(url, init);
    });
  };
  const healthyEngine = () =>
    stubEngine(async (url) => {
      if (url.endsWith("/risk/cards")) return { ok: true, status: 200, json: async () => ({ diabetes: { rows: 768 } }) };
      return {
        ok: true,
        status: 200,
        json: async () => ({ modelVersion: "2026-10-01", ignoredFields: [], results: [mlOk("diabetes", 0.72), mlOk("heart", 0.4), mlOk("kidney", 0.93)] }),
      };
    });

  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const makePatient = (data) =>
    prisma.patient.create({
      data: { gender: "MALE", phoneNumber: "0300", bloodGroup: "O+", createdByReceptionistId: ids.reception, assignedDoctorId: ids.doctor, ...data },
    });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");

    await prisma.$executeRawUnsafe(
      'TRUNCATE "RiskAssessment","LabResult","LabReport","Vitals","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const otherDoctor = await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    for (const [key, user] of [["doctor", doctor], ["otherDoctor", otherDoctor], ["reception", reception]]) {
      tokens[key] = await tokenFor(prisma, user.id);
    }

    const patient = await makePatient({
      fullName: "Adult Patient",
      dateOfBirth: new Date("1966-03-01"),
      cnic: "35202-1-1",
      weight: 82,
      chronicDiseases: "Type 2 diabetes, hypertension",
    });
    ids.patient = patient.id;

    const now = Date.now();
    const day = 24 * 60 * 60 * 1000;
    await prisma.vitals.create({ data: { patientId: patient.id, recordedById: doctor.id, systolicBp: 150, diastolicBp: 95, recordedAt: new Date(now - day) } });
    await prisma.labReport.create({
      data: {
        patientId: patient.id,
        enteredById: doctor.id,
        reportDate: new Date(now - 5 * day),
        results: {
          create: [
            { testCode: "GLU_F", testName: "Glucose", value: 150, unit: "mg/dL", flag: "HIGH" },
            { testCode: "HBA1C", testName: "HbA1c", value: 7.1, unit: "%", flag: "HIGH" },
            { testCode: "CREAT", testName: "Creatinine", value: 2.0, unit: "mg/dL", flag: "HIGH" },
            { testCode: "CHOL", testName: "Cholesterol", value: 260, unit: "mg/dL", flag: "HIGH" },
            { testCode: "LDL", testName: "LDL", value: 170, unit: "mg/dL", flag: "HIGH" },
          ],
        },
      },
    });
    // An older, worse fasting glucose must not override the newer one.
    await prisma.labReport.create({
      data: {
        patientId: patient.id,
        enteredById: doctor.id,
        reportDate: new Date(now - 90 * day),
        results: { create: [{ testCode: "GLU_F", testName: "Glucose", value: 300, unit: "mg/dL", flag: "CRITICAL_HIGH" }] },
      },
    });
  });

  beforeEach(() => {
    process.env.RISK_ENGINE_URL = ENGINE_URL;
    healthyEngine();
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  afterAll(async () => {
    delete process.env.RISK_ENGINE_URL;
    await prisma.$disconnect();
  });

  const inputs = (who = "doctor", patientId = ids.patient) => request.get(`/api/predictive/patients/${patientId}/inputs`).set(auth(who));
  const assess = (body = {}, who = "doctor", patientId = ids.patient) =>
    request.post(`/api/predictive/patients/${patientId}/assess`).set(auth(who)).send(body);

  describe("inputs from the record", () => {
    test("prefills features from the patient, vitals and latest labs with their sources", async () => {
      const res = await inputs();
      expect(res.status).toBe(200);
      expect(res.body.features).toMatchObject({
        sex: "MALE",
        systolicBp: 150,
        diastolicBp: 95,
        glucose: 150,
        totalCholesterol: 260,
        creatinine: 2,
      });
      expect(res.body.features.hypertension).toBeUndefined();
      expect(res.body.features.diabetes).toBeUndefined();
      expect(res.body.features.age).toBeGreaterThanOrEqual(59);
      expect(res.body.provenance.glucose.source).toBe("lab");
      expect(res.body.provenance.systolicBp.source).toBe("vitals");
    });

    test("uses the newest value of each lab, not the worst", async () => {
      expect((await inputs()).body.features.glucose).toBe(150);
    });

    test("BMI is unavailable until a height is known", async () => {
      const res = await inputs();
      expect(res.body.features.bmi).toBeUndefined();
      expect(res.body.heightCm).toBeNull();
    });

    test("the newest of several reports on the same day wins, deterministically", async () => {
      const patient = await makePatient({ fullName: "Same Day", dateOfBirth: new Date("1975-01-01"), cnic: "35202-2-2" });
      const reportDate = new Date();
      const report = (value) =>
        prisma.labReport.create({
          data: { patientId: patient.id, enteredById: ids.doctor, reportDate, results: { create: [{ testCode: "CREAT", testName: "Creatinine", value, unit: "mg/dL", flag: "NORMAL" }] } },
        });
      await report(1.0);
      await report(3.3);
      const res = await inputs("doctor", patient.id);
      expect(res.body.features.creatinine).toBe(3.3);
    });

    test("an old value is still found when many newer rows exist for other tests", async () => {
      const patient = await makePatient({ fullName: "Old Value", dateOfBirth: new Date("1975-01-01"), cnic: "35202-2-3" });
      const longAgo = new Date(Date.now() - 3 * 365 * 24 * 60 * 60 * 1000);
      await prisma.labReport.create({
        data: { patientId: patient.id, enteredById: ids.doctor, reportDate: longAgo, results: { create: [{ testCode: "HBA1C", testName: "HbA1c", value: 6.9, unit: "%", flag: "HIGH" }] } },
      });
      for (let i = 0; i < 40; i += 1) {
        await prisma.vitals.create({ data: { patientId: patient.id, recordedById: ids.doctor, heartRate: 70 + i } });
      }
      const res = await inputs("doctor", patient.id);
      expect(res.body.extraLabs.hba1c.value).toBe(6.9);
    });
  });

  describe("assessment", () => {
    test("sends the features to the model service and combines scores with guidelines", async () => {
      const res = await assess({ overrides: { heightCm: 170 } });
      expect(res.status).toBe(201);

      const call = engineCalls.find((c) => c.url === `${ENGINE_URL}/predict/risk`);
      expect(call.body.features).toMatchObject({ glucose: 150, systolicBp: 150, creatinine: 2 });
      expect(call.body.features.bmi).toBeCloseTo(28.4, 1);

      const byKey = Object.fromEntries(res.body.conditions.map((c) => [c.key, c]));
      expect(Object.keys(byKey)).toEqual(["diabetes", "heart", "kidney", "hypertension", "dyslipidaemia"]);
      expect(byKey.diabetes).toMatchObject({ category: "high", probability: 0.72 });
      expect(byKey.diabetes.guideline.status).toBe("Diabetes range");
      expect(byKey.heart.category).toBe("medium");
      expect(byKey.kidney.guideline.status).toMatch(/G3b/);
      expect(byKey.hypertension).toMatchObject({ category: "high", probability: null });
      expect(byKey.dyslipidaemia.category).toBe("high");
      expect(res.body.topCategory).toBe("high");
      expect(res.body).toMatchObject({ mlAvailable: true, modelVersion: "2026-10-01" });
      expect(res.body.disclaimer).toMatch(/not a forecast/);
      expect(byKey.diabetes.interventions.length).toBeGreaterThan(0);
    });

    test("doctor-entered values win over the record and are labelled as such", async () => {
      const res = await assess({ overrides: { systolicBp: 118, diastolicBp: 76, glucose: 88 } });
      expect(res.body.inputs.features).toMatchObject({ systolicBp: 118, glucose: 88 });
      expect(res.body.inputs.provenance.systolicBp.source).toBe("clinician");
      const bp = res.body.conditions.find((c) => c.key === "hypertension");
      expect(bp.guideline.status).toMatch(/Elevated|Normal/);
    });

    test("is stored and shows up in the history, newest first", async () => {
      const before = await prisma.riskAssessment.count({ where: { patientId: ids.patient } });
      const res = await assess();
      expect(await prisma.riskAssessment.count({ where: { patientId: ids.patient } })).toBe(before + 1);

      const history = await request.get(`/api/predictive/patients/${ids.patient}/history`).set(auth("doctor"));
      expect(history.status).toBe(200);
      expect(history.body.assessments[0]).toMatchObject({ id: res.body.id, topCategory: "high", mlAvailable: true });
      expect(history.body.assessments[0].conditions.find((c) => c.key === "kidney").category).toBe("high");
    });

    test("guideline results say when they were measured and flag data older than a year", async () => {
      const patient = await makePatient({ fullName: "Old Data", dateOfBirth: new Date("1970-01-01"), cnic: "35202-9-1" });
      const twoYearsAgo = new Date(Date.now() - 2 * 365 * 24 * 60 * 60 * 1000);
      await prisma.vitals.create({ data: { patientId: patient.id, recordedById: ids.doctor, systolicBp: 150, diastolicBp: 95, recordedAt: twoYearsAgo } });
      const recent = await prisma.vitals.count();
      expect(recent).toBeGreaterThan(0);

      const res = await assess({}, "doctor", patient.id);
      const bp = res.body.conditions.find((c) => c.key === "hypertension");
      expect(bp.guideline).toMatchObject({ stale: true });
      expect(new Date(bp.guideline.measuredOn).getFullYear()).toBe(twoYearsAgo.getFullYear());

      const typed = await assess({ overrides: { systolicBp: 150, diastolicBp: 95 } }, "doctor", patient.id);
      const typedBp = typed.body.conditions.find((c) => c.key === "hypertension");
      expect(typedBp.guideline.measuredOn).toBeUndefined();
      expect(typedBp.guideline.stale).toBeUndefined();
    });

    test("a typed glucose replaces the recorded fasting glucose in the guideline as well as the model", async () => {
      const patient = await makePatient({ fullName: "Typed Glucose", dateOfBirth: new Date("1970-01-01"), cnic: "35202-9-2" });
      await prisma.labReport.create({
        data: { patientId: patient.id, enteredById: ids.doctor, reportDate: new Date(), results: { create: [{ testCode: "GLU_F", testName: "Glucose", value: 130, unit: "mg/dL", flag: "HIGH" }] } },
      });
      const recorded = await assess({}, "doctor", patient.id);
      expect(recorded.body.conditions.find((c) => c.key === "diabetes").guideline.status).toBe("Diabetes range");

      const typed = await assess({ overrides: { glucose: 90 } }, "doctor", patient.id);
      const guidelineText = typed.body.conditions.find((c) => c.key === "diabetes").guideline;
      expect(guidelineText.status).toBe("Normal glycaemia");
      expect(guidelineText.detail).not.toMatch(/130/);
      expect(engineCalls.at(-1).body.features.glucose).toBe(90);
    });

    test("hypoglycaemia and low blood pressure in the record are not reported as normal", async () => {
      const patient = await makePatient({ fullName: "Low Values", dateOfBirth: new Date("1980-01-01"), cnic: "35202-9-3" });
      await prisma.vitals.create({ data: { patientId: patient.id, recordedById: ids.doctor, systolicBp: 82, diastolicBp: 50 } });
      await prisma.labReport.create({
        data: { patientId: patient.id, enteredById: ids.doctor, reportDate: new Date(), results: { create: [{ testCode: "GLU_F", testName: "Glucose", value: 48, unit: "mg/dL", flag: "CRITICAL_LOW" }] } },
      });
      const res = await assess({}, "doctor", patient.id);
      const byKey = Object.fromEntries(res.body.conditions.map((c) => [c.key, c]));
      expect(byKey.diabetes.guideline).toMatchObject({ status: "Low glucose", category: "high" });
      expect(byKey.hypertension.guideline.status).toBe("Low blood pressure range");
    });

    test("remembers the last height the doctor entered", async () => {
      await assess({ overrides: { heightCm: 181 } });
      const res = await inputs();
      expect(res.body.heightCm).toBe(181);
      expect(res.body.features.bmi).toBeCloseTo(25.0, 1);
    });

    test("falls back to guidelines when the model service is down", async () => {
      stubEngine(async () => {
        throw new Error("ECONNREFUSED");
      });
      const res = await assess();
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ mlAvailable: false, mlError: "The risk engine is unreachable", modelVersion: null });
      const keys = res.body.conditions.map((c) => c.key);
      expect(keys).toEqual(["diabetes", "heart", "kidney", "hypertension", "dyslipidaemia"]);
      const heart = res.body.conditions.find((c) => c.key === "heart");
      expect(heart).toMatchObject({ category: "unknown", ml: { status: "unavailable", message: "The risk engine is unreachable" } });
      expect(res.body.conditions.every((c) => c.probability === null)).toBe(true);
      expect(res.body.topCategory).toBe("high");
    });

    test("reports a misconfigured service instead of failing", async () => {
      delete process.env.RISK_ENGINE_URL;
      const res = await assess();
      expect(res.status).toBe(201);
      expect(res.body.mlError).toMatch(/not configured/);
    });

    test("a service error status degrades the same way", async () => {
      stubEngine(async () => ({ ok: false, status: 500, json: async () => ({}) }));
      const res = await assess();
      expect(res.body).toMatchObject({ mlAvailable: false, mlError: expect.stringContaining("500") });
    });

    test("values the model service rejects still get guideline results, including crisis-range blood pressure", async () => {
      stubEngine(async () => ({ ok: false, status: 422, json: async () => ({ detail: "Systolic BP must be between 60 and 260 mmHg" }) }));
      const before = await prisma.riskAssessment.count();
      const res = await assess({ overrides: { systolicBp: 270, diastolicBp: 130 } });
      expect(res.status).toBe(201);
      expect(res.body).toMatchObject({ mlAvailable: false });
      expect(res.body.mlError).toMatch(/could not score these values: Systolic BP must be between/);
      const bp = res.body.conditions.find((c) => c.key === "hypertension");
      expect(bp.guideline.status).toMatch(/crisis/);
      expect(bp.category).toBe("high");
      expect(await prisma.riskAssessment.count()).toBe(before + 1);
    });

    test("a non-text 422 detail is not passed to the client", async () => {
      stubEngine(async () => ({ ok: false, status: 422, json: async () => ({ detail: [{ loc: ["body"], msg: "bad" }] }) }));
      const res = await assess();
      expect(res.body.mlError).toBe("The risk engine could not score these values");
    });

    test("a malformed engine response is treated as unavailable instead of crashing", async () => {
      const bodies = [{ results: "nope" }, { results: [null, 5] }, { results: [{ condition: "diabetes", status: "ok", probability: 5, prevalence: 0.3 }] }, null, "text"];
      const outcomes = [];
      for (const body of bodies) {
        stubEngine(async () => ({ ok: true, status: 200, json: async () => body }));
        const res = await assess();
        outcomes.push([res.status, res.body.mlAvailable, res.body.mlError]);
      }
      expect(outcomes.every(([status, available, error]) => status === 201 && available === false && /unexpected response/.test(error))).toBe(true);
    });

    test("only whitelisted engine fields are stored, and long strings are cut", async () => {
      stubEngine(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          modelVersion: "v".repeat(500),
          secret: "leak",
          results: [{ ...mlOk("diabetes", 0.5), injected: "<script>", drivers: [{ feature: "f", label: "L".repeat(500), value: 1, contribution: 1, direction: "increases", extra: 1 }, { label: "bad", contribution: "x", direction: "increases" }] }],
        }),
      }));
      const res = await assess();
      const diabetes = res.body.conditions.find((c) => c.key === "diabetes");
      expect(res.body.modelVersion.length).toBe(40);
      expect(JSON.stringify(res.body)).not.toMatch(/leak|<script>|injected/);
      expect(diabetes.ml.drivers).toHaveLength(1);
      expect(diabetes.ml.drivers[0].label.length).toBe(100);
    });

    test("an unknown condition from the engine is dropped", async () => {
      stubEngine(async () => ({ ok: true, status: 200, json: async () => ({ modelVersion: "x", results: [mlOk("diabetes", 0.4), { ...mlOk("cancer", 0.9), condition: "cancer" }] }) }));
      const res = await assess();
      expect(res.body.conditions.map((c) => c.key)).not.toContain("cancer");
      expect(res.body.mlAvailable).toBe(true);
    });
  });

  describe("validation and access", () => {
    test.each([
      [{ overrides: { age: 40 } }, "cannot be overridden"],
      [{ overrides: { hypertension: 1 } }, "cannot be overridden"],
      [{ overrides: { diabetes: 1 } }, "cannot be overridden"],
      [{ overrides: { systolicBp: 0 } }, "systolicBp must be between"],
      [{ overrides: { glucose: -5 } }, "glucose must be between"],
      [{ overrides: { creatinine: 500 } }, "creatinine must be between"],
      [{ overrides: { exerciseAngina: 0.5 } }, "must be 0 or 1"],
      [{ overrides: { sex: "MALE" } }, "cannot be overridden"],
      [{ overrides: { glucose: "high" } }, "must be numbers"],
      [{ overrides: { glucose: [1, 2] } }, "must be numbers"],
      [{ overrides: { heightCm: 50 } }, "heightCm must be between"],
      [{ overrides: [1, 2] }, "must be an object"],
      [{ overrides: "x" }, "must be an object"],
    ])("rejects %j", async (body, message) => {
      const res = await assess(body);
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toContain(message);
    });

    test("patients under 18 cannot be assessed", async () => {
      const child = await makePatient({ fullName: "Child", dateOfBirth: new Date(Date.now() - 10 * 365 * 24 * 60 * 60 * 1000), cnic: "35202-3-3" });
      const res = await assess({}, "doctor", child.id);
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/under 18/);
    });

    test("only the assigned doctor may assess, read inputs or read history", async () => {
      const statuses = [
        (await assess({}, "otherDoctor")).status,
        (await inputs("otherDoctor")).status,
        (await request.get(`/api/predictive/patients/${ids.patient}/history`).set(auth("otherDoctor"))).status,
      ];
      expect(statuses).toEqual([403, 403, 403]);
    });

    test("receptionists and anonymous callers are refused; unknown patients are 404", async () => {
      const anon = await request.get(`/api/predictive/patients/${ids.patient}/inputs`);
      expect([(await assess({}, "reception")).status, anon.status, (await inputs("doctor", 99999)).status]).toEqual([403, 401, 404]);
    });

    test("ids that are not valid integers are a 400", async () => {
      expect((await inputs("doctor", "abc")).status).toBe(400);
      expect((await inputs("doctor", "1e20")).status).toBe(400);
    });
  });

  describe("cohort ranking and model cards", () => {
    test("assigned patients are ranked from highest to lowest risk, unassessed last", async () => {
      const low = await makePatient({ fullName: "Low Risk", dateOfBirth: new Date("1990-01-01"), cnic: "35202-4-4" });
      await makePatient({ fullName: "Never Assessed", dateOfBirth: new Date("1991-01-01"), cnic: "35202-5-5" });
      await prisma.riskAssessment.create({
        data: { patientId: low.id, doctorId: ids.doctor, inputs: "{}", results: JSON.stringify({ mlAvailable: true, conditions: [] }), topCategory: "low" },
      });
      await assess();

      const res = await request.get("/api/predictive/cohort").set(auth("doctor"));
      expect(res.status).toBe(200);
      const names = res.body.patients.map((p) => p.fullName);
      expect(names.indexOf("Adult Patient")).toBeLessThan(names.indexOf("Low Risk"));
      expect(names.indexOf("Low Risk")).toBeLessThan(names.indexOf("Never Assessed"));
      expect(res.body.patients.find((p) => p.fullName === "Never Assessed").latest).toBeNull();
    });

    test("another doctor's cohort does not include these patients", async () => {
      const res = await request.get("/api/predictive/cohort").set(auth("otherDoctor"));
      expect(res.body.patients).toEqual([]);
    });

    test("model cards are proxied, and an unavailable service is reported", async () => {
      const ok = await request.get("/api/predictive/models").set(auth("doctor"));
      expect(ok.body).toMatchObject({ available: true, cards: { diabetes: { rows: 768 } } });

      stubEngine(async () => {
        throw new Error("down");
      });
      const down = await request.get("/api/predictive/models").set(auth("doctor"));
      expect(down.body).toMatchObject({ available: false, cards: {} });
    });
  });
});
