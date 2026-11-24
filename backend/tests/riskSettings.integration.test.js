// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// Clinic risk settings: who may change them, the bounds, the history, and what they do (and do not) move.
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

const ENGINE_URL = "http://risk-engine.test";
const realFetch = global.fetch;
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);
const RANK = { low: 0, medium: 1, high: 2 };

const mlOk = (condition, probability) => ({
  condition,
  status: "ok",
  probability,
  prevalence: 0.35,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "test", cvAuc: 0.84, caveat: "test" },
});

describeDb("clinic risk settings (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  let cnic = 0;
  const makePatient = (data = {}) =>
    prisma.patient.create({
      data: {
        fullName: "Patient",
        gender: "MALE",
        phoneNumber: "0300",
        bloodGroup: "O+",
        dateOfBirth: new Date("1966-03-01"),
        cnic: `35202-9${String((cnic += 1)).padStart(6, "0")}-1`,
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
        ...data,
      },
    });
  const addLab = (patientId, testCode, value, when) =>
    prisma.labReport.create({
      data: { patientId, enteredById: ids.doctor, reportDate: when, results: { create: [{ testCode, testName: testCode, value, unit: "", flag: "NORMAL" }] } },
    });

  const getSettings = (who) => request.get("/api/predictive/settings").set(auth(who));
  const putSettings = (body, who = "admin") => request.put("/api/predictive/settings").set(auth(who)).send(body);
  const getHistory = (who) => request.get("/api/predictive/settings/history").set(auth(who));
  const assess = (patientId) => request.post(`/api/predictive/patients/${patientId}/assess`).set(auth("doctor")).send({});
  const engineWith = (probabilities) => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ modelVersion: "t", ignoredFields: [], results: Object.entries(probabilities).map(([c, p]) => mlOk(c, p)) }),
    }));
  };
  const clearState = () =>
    prisma.$executeRawUnsafe('TRUNCATE "RiskSettingsHistory","RiskSettings","RiskRecalibration" RESTART IDENTITY CASCADE');

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","FollowUp","Alert","RiskProfile","RiskAssessment","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const users = {
      admin: await makeUser({ fullName: "Admin One", email: "admin@t.io", role: "SYSTEM_ADMIN" }),
      labAdmin: await makeUser({ fullName: "Lab", email: "lab@t.io", role: "LAB_ADMIN" }),
      doctor: await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" }),
      reception: await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" }),
      student: await makeUser({ fullName: "Stu", email: "s@t.io", role: "STUDENT" }),
    };
    for (const [key, user] of Object.entries(users)) {
      ids[key] = user.id;
      tokens[key] = await tokenFor(prisma, user.id);
    }
  });

  beforeEach(async () => {
    process.env.RISK_ENGINE_URL = ENGINE_URL;
    await clearState();
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  afterAll(async () => {
    delete process.env.RISK_ENGINE_URL;
    await clearState();
    await prisma.$disconnect();
  });

  describe("who may read and who may change", () => {
    test("with nothing saved the defaults are today's values at version 0, with the limits", async () => {
      const res = await getSettings("doctor");
      expect(res.status).toBe(200);
      expect(res.body.version).toBe(0);
      expect(res.body.bands.diabetes).toEqual({ mediumFrom: 0.3, highFrom: 0.6 });
      expect(res.body.followUpWindowDays).toBe(90);
      expect(res.body.limits.bands.minGap).toBe(0.1);
      expect(res.body.limits.careGapRules.find((r) => r.ruleId === "hba1c-monitoring")).toMatchObject({ defaultDays: 183, maxDays: 366 });
      expect(res.body.limits.careGapRules.find((r) => r.ruleId === "bp-measured")).toMatchObject({ defaultDays: 183, maxDays: 366 });
      expect(res.body.limits.careGapRules.find((r) => r.ruleId === "egfr-declining-recheck")).toMatchObject({ defaultDays: 365, maxDays: 730 });
    });

    test.each(["doctor", "admin"])("%s can read", async (who) => {
      expect((await getSettings(who)).status).toBe(200);
    });

    test.each(["reception", "student", "labAdmin"])("%s cannot read, change or see the history", async (who) => {
      expect((await getSettings(who)).status).toBe(403);
      expect((await putSettings({ reason: "try", bands: { heart: { mediumFrom: 0.2 } } }, who)).status).toBe(403);
      expect((await getHistory(who)).status).toBe(403);
    });

    test("a doctor cannot change or see the history, and nothing is saved by the attempt", async () => {
      const res = await putSettings({ reason: "I would like it lower", bands: { heart: { mediumFrom: 0.2 } } }, "doctor");
      expect(res.status).toBe(403);
      expect((await getHistory("doctor")).status).toBe(403);
      expect((await getSettings("admin")).body.version).toBe(0);
      expect(await prisma.riskSettingsHistory.count()).toBe(0);
    });

    test("an unauthenticated request is refused", async () => {
      expect((await request.get("/api/predictive/settings")).status).toBe(401);
      expect((await request.put("/api/predictive/settings").send({})).status).toBe(401);
    });

    test("the doctor-only routes still refuse an administrator", async () => {
      expect((await request.get("/api/predictive/cohort").set(auth("admin"))).status).toBe(403);
    });
  });

  describe("saving", () => {
    test("an administrator's change is saved, versioned and kept in the history with who, when, why, old and new", async () => {
      const res = await putSettings({ reason: "Local audit showed too many medium results", bands: { diabetes: { mediumFrom: 0.25, highFrom: 0.55 } }, careGapIntervals: { "hba1c-monitoring": 120 } });
      expect(res.status).toBe(200);
      expect(res.body.version).toBe(1);
      expect(res.body.bands.diabetes).toEqual({ mediumFrom: 0.25, highFrom: 0.55 });
      expect(res.body.bands.heart).toEqual({ mediumFrom: 0.3, highFrom: 0.6 });
      expect(res.body.careGapIntervals).toEqual({ "hba1c-monitoring": 120 });

      const second = await putSettings({ reason: "Window to 120 days", followUpWindowDays: 120, expectedVersion: 1 });
      expect(second.body.version).toBe(2);

      const { body } = await getHistory("admin");
      expect(body.history.map((h) => h.version)).toEqual([2, 1]);
      expect(body.history[1]).toMatchObject({ reason: "Local audit showed too many medium results", changedBy: { id: ids.admin, fullName: "Admin One" } });
      expect(body.history[1].oldValues.bands.diabetes).toEqual({ mediumFrom: 0.3, highFrom: 0.6 });
      expect(body.history[1].newValues.bands.diabetes).toEqual({ mediumFrom: 0.25, highFrom: 0.55 });
      expect(body.history[1].changedAt).toBeTruthy();
      expect(body.history[0].oldValues.followUpWindowDays).toBe(90);
      expect(body.history[0].newValues.followUpWindowDays).toBe(120);
      expect((await getSettings("doctor")).body.bands.diabetes).toEqual({ mediumFrom: 0.25, highFrom: 0.55 });
    });

    test("the change is audit-logged", async () => {
      await putSettings({ reason: "audit trail check", bands: { heart: { mediumFrom: 0.2 } } });
      let row = null;
      for (let i = 0; i < 20 && !row; i += 1) {
        row = await prisma.auditLog.findFirst({ where: { action: "RISK_SETTINGS_CHANGE" } });
        if (!row) await new Promise((r) => setTimeout(r, 50));
      }
      expect(row).toMatchObject({ userId: ids.admin, method: "PUT", statusCode: 200 });
    });

    test("a stale expectedVersion is a conflict and changes nothing", async () => {
      await putSettings({ reason: "first", bands: { heart: { mediumFrom: 0.2 } } });
      const res = await putSettings({ reason: "second", bands: { heart: { mediumFrom: 0.15 } }, expectedVersion: 0 });
      expect(res.status).toBe(409);
      expect((await getSettings("admin")).body.bands.heart.mediumFrom).toBe(0.2);
      expect(await prisma.riskSettingsHistory.count()).toBe(1);
    });

    test.each([
      ["a missing reason", { bands: { heart: { mediumFrom: 0.2 } } }, /reason/],
      ["a too-short reason", { reason: "x", bands: { heart: { mediumFrom: 0.2 } } }, /reason/],
      ["mediumFrom under the floor", { reason: "test", bands: { diabetes: { mediumFrom: 0.05 } } }, /mediumFrom must be between 0.1 and 0.5/],
      ["mediumFrom over the ceiling", { reason: "test", bands: { diabetes: { mediumFrom: 0.55, highFrom: 0.9 } } }, /mediumFrom must be between 0.1 and 0.5/],
      ["highFrom under the floor", { reason: "test", bands: { kidney: { mediumFrom: 0.1, highFrom: 0.25 } } }, /highFrom must be between 0.3 and 0.9/],
      ["highFrom over the ceiling", { reason: "test", bands: { kidney: { highFrom: 0.95 } } }, /highFrom must be between 0.3 and 0.9/],
      ["highFrom too close to mediumFrom", { reason: "test", bands: { heart: { mediumFrom: 0.5, highFrom: 0.55 } } }, /at least 0.1 above mediumFrom/],
      ["a non-numeric band", { reason: "test", bands: { heart: { mediumFrom: "low" } } }, /must be a number/],
      ["an unknown condition", { reason: "test", bands: { hypertension: { mediumFrom: 0.2, highFrom: 0.5 } } }, /no model band/],
      ["an interval under 30 days", { reason: "test", careGapIntervals: { "hba1c-monitoring": 20 } }, /between 30 and 366 days/],
      ["an interval over twice the default", { reason: "test", careGapIntervals: { "hba1c-monitoring": 367 } }, /between 30 and 366 days/],
      ["an interval over 730 days", { reason: "test", careGapIntervals: { "uacr-annual": 800 } }, /between 30 and 730 days/],
      ["an unknown rule", { reason: "test", careGapIntervals: { nonsense: 100 } }, /not a rule whose interval can be changed/],
      ["a window under 30 days", { reason: "test", followUpWindowDays: 10 }, /followUpWindowDays/],
      ["a window over 730 days", { reason: "test", followUpWindowDays: 900 }, /followUpWindowDays/],
      ["an unknown field", { reason: "test", bands: { heart: { mediumFrom: 0.2 } }, isAdmin: true }, /unknown field/],
      ["no change at all", { reason: "test", bands: { heart: { mediumFrom: 0.3, highFrom: 0.6 } } }, /nothing to change/],
    ])("rejects %s with a clear message and saves nothing", async (_name, body, message) => {
      const res = await putSettings(body);
      expect(res.status).toBe(400);
      expect(JSON.stringify(res.body)).toMatch(message);
      expect((await getSettings("admin")).body.version).toBe(0);
      expect(await prisma.riskSettingsHistory.count()).toBe(0);
    });

    test("a change that breaks a bound does not save the valid parts either", async () => {
      const res = await putSettings({ reason: "mixed", bands: { heart: { mediumFrom: 0.2 } }, careGapIntervals: { "hba1c-monitoring": 5 } });
      expect(res.status).toBe(400);
      expect((await getSettings("admin")).body.bands.heart.mediumFrom).toBe(0.3);
    });
  });

  describe("what the settings move", () => {
    let patientId;
    beforeEach(async () => {
      patientId = (await makePatient({ fullName: "Band Patient" })).id;
    });

    test("with defaults an assessment stores version 0 and the bands used", async () => {
      engineWith({ heart: 0.4, diabetes: 0.4, kidney: 0.4 });
      const res = await assess(patientId);
      expect(res.status).toBe(201);
      expect(res.body.settings).toEqual({ version: 0, bands: expect.objectContaining({ heart: { mediumFrom: 0.3, highFrom: 0.6 } }) });
      const heart = res.body.conditions.find((c) => c.key === "heart");
      expect(heart).toMatchObject({ category: "medium", thresholds: { mediumFrom: 0.3, highFrom: 0.6 } });
      const row = await prisma.riskAssessment.findUnique({ where: { id: res.body.id } });
      expect(row.settingsVersion).toBe(0);
      expect(JSON.parse(row.results).settings.version).toBe(0);
    });

    test("a lower band moves a model-only category and the assessment records the new version", async () => {
      await putSettings({ reason: "tighten heart", bands: { heart: { mediumFrom: 0.2, highFrom: 0.35 } } });
      engineWith({ heart: 0.4, diabetes: 0.4, kidney: 0.4 });
      const res = await assess(patientId);
      const heart = res.body.conditions.find((c) => c.key === "heart");
      expect(heart).toMatchObject({ category: "high", mlCategory: "high", thresholds: { mediumFrom: 0.2, highFrom: 0.35 } });
      expect(res.body.settings.version).toBe(1);
      expect((await prisma.riskAssessment.findUnique({ where: { id: res.body.id } })).settingsVersion).toBe(1);
      const history = await request.get(`/api/predictive/patients/${patientId}/history`).set(auth("doctor"));
      expect(history.body.assessments[0].settingsVersion).toBe(1);
    });

    test("a high band cannot make a guideline-flagged result less severe", async () => {
      await addLab(patientId, "CREAT", 3.2, daysAgo(3)); // eGFR in the G4 range: the kidney guideline says high
      await addLab(patientId, "HBA1C", 8.1, daysAgo(3));
      await putSettings({ reason: "loosen", bands: { kidney: { mediumFrom: 0.5, highFrom: 0.9 }, diabetes: { mediumFrom: 0.5, highFrom: 0.9 } } });
      engineWith({ heart: 0.1, diabetes: 0.05, kidney: 0.05 });
      const res = await assess(patientId);
      for (const key of ["kidney", "diabetes"]) {
        const condition = res.body.conditions.find((c) => c.key === key);
        expect(condition.mlCategory).toBe("low");
        expect(condition.guideline).not.toBeNull();
        expect(RANK[condition.category]).toBeGreaterThanOrEqual(RANK[condition.guideline.category]);
        expect(condition.guideline.category).not.toBe("low");
      }
      expect(res.body.conditions.find((c) => c.key === "kidney").category).toBe("high");
    });

    test("what-if uses the same bands for before and after", async () => {
      await putSettings({ reason: "tighten", bands: { heart: { mediumFrom: 0.1, highFrom: 0.3 } } });
      engineWith({ heart: 0.35, diabetes: 0.1, kidney: 0.1 });
      const res = await request.post(`/api/predictive/patients/${patientId}/what-if`).set(auth("doctor")).send({ changes: { systolicBp: 130 } });
      expect(res.status).toBe(200);
      expect(res.body.settingsVersion).toBe(1);
      const heart = res.body.conditions.find((c) => c.key === "heart");
      expect(heart).toMatchObject({ beforeCategory: "high", afterCategory: "high", thresholds: { mediumFrom: 0.1, highFrom: 0.3 } });
    });

    test("the cohort flags an assessment made under earlier settings", async () => {
      engineWith({ heart: 0.4, diabetes: 0.4, kidney: 0.4 });
      await assess(patientId);
      let cohort = await request.get("/api/predictive/cohort").set(auth("doctor"));
      expect(cohort.body.patients.find((p) => p.id === patientId).latest.settingsChangedSince).toBe(false);
      await putSettings({ reason: "change", followUpWindowDays: 100 });
      cohort = await request.get("/api/predictive/cohort").set(auth("doctor"));
      expect(cohort.body.patients.find((p) => p.id === patientId).latest).toMatchObject({ settingsVersion: 0, settingsChangedSince: true });
      const triage = await request.get("/api/predictive/cohort/triage").set(auth("doctor"));
      expect(triage.body.settingsVersion).toBe(1);
      expect(triage.body.patients.find((p) => p.id === patientId).latest.settingsChangedSince).toBe(true);
    });
  });

  describe("care-gap intervals", () => {
    const hba1cGap = async (patientId) => {
      const res = await request.get(`/api/predictive/patients/${patientId}/care-gaps`).set(auth("doctor"));
      return res.body.gaps.find((g) => g.ruleId === "hba1c-monitoring");
    };

    test("the default interval is replaced by the clinic's, and the follow-up check uses it too", async () => {
      const patient = await makePatient({ fullName: "Gap Patient" });
      await prisma.riskProfile.create({ data: { patientId: patient.id, hasDiabetes: true } });
      await addLab(patient.id, "HBA1C", 6.8, daysAgo(150)); // not above 7, so the 183-day interval applies

      expect((await hba1cGap(patient.id)).status).toBe("ok");
      await putSettings({ reason: "twice yearly is too long here", careGapIntervals: { "hba1c-monitoring": 120 } });
      const gap = await hba1cGap(patient.id);
      expect(gap).toMatchObject({ status: "overdue", daysOverdue: 30 });
      expect(gap.why).toMatch(/at least every 120 days/);

      const followUp = await request.post(`/api/predictive/patients/${patient.id}/care-gaps/follow-up`).set(auth("doctor")).send({ ruleId: "hba1c-monitoring" });
      expect(followUp.status).toBe(201);

      await putSettings({ reason: "back to default", careGapIntervals: { "hba1c-monitoring": null } });
      expect((await hba1cGap(patient.id)).status).toBe("ok");
    });
  });
});
