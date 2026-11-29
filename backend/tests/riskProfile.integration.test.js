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

const ENGINE_URL = "http://risk-engine.test";
const realFetch = global.fetch;

const mlOk = (condition, probability) => ({
  condition,
  label: condition,
  status: "ok",
  probability,
  prevalence: 0.35,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "test", cvAuc: 0.84, caveat: "test caveat" },
});

// The FINDRISC answers, which FULL_PROFILE leaves unrecorded: they read back as null, never as "no".
const FINDRISC_UNSET = { familyHistoryDiabetesDegree: null, everOnBpMedication: null, everHighGlucose: null, activeThirtyMinDaily: null, fruitVegDaily: null };

const FULL_PROFILE = {
  smokingStatus: "CURRENT",
  familyHistoryDiabetes: "BOTH_PARENTS",
  familyHistoryPrematureCvd: true,
  waistCm: 102,
  physicalActivity: "SEDENTARY",
  onBpTreatment: true,
  hasDiabetes: false,
};

let cnicCounter = 0;
const nextCnic = () => `35202-${String((cnicCounter += 1)).padStart(7, "0")}-1`;

describeDb("risk profile and published scores (integration)", () => {
  let request;
  let prisma;
  let engineCalls;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const stubEngine = (diabetes = 0.1) => {
    engineCalls = [];
    global.fetch = jest.fn(async (url, init) => {
      engineCalls.push(JSON.parse(init.body));
      return {
        ok: true,
        status: 200,
        json: async () => ({ modelVersion: "v1", ignoredFields: [], results: [mlOk("diabetes", diabetes), mlOk("heart", 0.1), mlOk("kidney", 0.1)] }),
      };
    });
  };

  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const makePatient = (data) =>
    prisma.patient.create({
      data: {
        gender: "MALE",
        phoneNumber: "0300",
        bloodGroup: "O+",
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
        dateOfBirth: new Date("1966-03-01"),
        cnic: nextCnic(),
        ...data,
      },
    });
  const addLabs = (patientId, results) =>
    prisma.labReport.create({
      data: {
        patientId,
        enteredById: ids.doctor,
        reportDate: new Date(),
        results: { create: results.map(([testCode, value, unit]) => ({ testCode, testName: testCode, value, unit, flag: "NORMAL" })) },
      },
    });

  const getProfile = (patientId, who = "doctor") => request.get(`/api/predictive/patients/${patientId}/profile`).set(auth(who));
  const putProfile = (patientId, body, who = "doctor") => request.put(`/api/predictive/patients/${patientId}/profile`).set(auth(who)).send(body);
  const assess = (patientId, overrides = {}) => request.post(`/api/predictive/patients/${patientId}/assess`).set(auth("doctor")).send({ overrides });
  const scoreOf = (body, id) => body.publishedScores.find((s) => s.id === id);

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","RiskProfile","RiskAssessment","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const other = await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    for (const [key, user] of [["doctor", doctor], ["other", other], ["reception", reception]]) tokens[key] = await tokenFor(prisma, user.id);
  });

  beforeEach(() => {
    process.env.RISK_ENGINE_URL = ENGINE_URL;
    stubEngine();
  });
  afterEach(() => {
    global.fetch = realFetch;
  });
  afterAll(async () => {
    delete process.env.RISK_ENGINE_URL;
    await prisma.$disconnect();
  });

  describe("profile API", () => {
    test("a patient with no profile gets every field as null, not as 'no'", async () => {
      const patient = await makePatient({ fullName: "Empty" });
      const res = await getProfile(patient.id);
      expect(res.status).toBe(200);
      expect(Object.values(res.body.profile).every((v) => v === null)).toBe(true);
      expect(res.body.updatedAt).toBeNull();
    });

    test("saves, reads back, and records who changed it", async () => {
      const patient = await makePatient({ fullName: "Saved" });
      const put = await putProfile(patient.id, FULL_PROFILE);
      expect(put.status).toBe(200);
      expect(put.body.profile).toEqual({ ...FULL_PROFILE, ...FINDRISC_UNSET });
      expect(put.body.updatedById).toBe(ids.doctor);
      const read = await getProfile(patient.id);
      expect(read.body.profile).toEqual({ ...FULL_PROFILE, ...FINDRISC_UNSET });
      expect(await prisma.riskProfile.count({ where: { patientId: patient.id } })).toBe(1);
    });

    test("saves and reads back the five FINDRISC answers, and a false answer is kept as false, not cleared", async () => {
      const patient = await makePatient({ fullName: "Findrisc" });
      const answers = { familyHistoryDiabetesDegree: "SECOND_DEGREE", everOnBpMedication: false, everHighGlucose: true, activeThirtyMinDaily: false, fruitVegDaily: false };
      const put = await putProfile(patient.id, answers);
      expect(put.status).toBe(200);
      expect(put.body.profile).toMatchObject(answers);
      const read = await getProfile(patient.id);
      expect(read.body.profile).toMatchObject(answers);
      expect((await putProfile(patient.id, { familyHistoryDiabetesDegree: "COUSIN" })).status).toBe(400);
      expect((await putProfile(patient.id, { everHighGlucose: "yes" })).status).toBe(400);
    });

    test("a partial update keeps the other fields and null clears one", async () => {
      const patient = await makePatient({ fullName: "Partial" });
      await putProfile(patient.id, FULL_PROFILE);
      const res = await putProfile(patient.id, { waistCm: 90, smokingStatus: null });
      expect(res.body.profile).toEqual({ ...FULL_PROFILE, ...FINDRISC_UNSET, waistCm: 90, smokingStatus: null });
      expect(await prisma.riskProfile.count({ where: { patientId: patient.id } })).toBe(1);
    });

    test("never changes unrelated patient fields", async () => {
      const patient = await makePatient({ fullName: "Untouched", weight: 77, heightCm: 170, chronicDiseases: "Asthma" });
      const before = await prisma.patient.findUnique({ where: { id: patient.id } });
      const rejected = await putProfile(patient.id, { ...FULL_PROFILE, weight: 1, fullName: "Hacked" });
      expect(rejected.status).toBe(400);
      await putProfile(patient.id, FULL_PROFILE);
      const after = await prisma.patient.findUnique({ where: { id: patient.id } });
      expect(after).toEqual(before);
    });

    test.each([
      ["an unknown field", { weight: 80 }],
      ["a waist below 40 cm", { waistCm: 39 }],
      ["a waist above 200 cm", { waistCm: 201 }],
      ["a waist as text", { waistCm: "90" }],
      ["a smoking status outside the list", { smokingStatus: "SOMETIMES" }],
      ["an activity level outside the list", { physicalActivity: "ATHLETE" }],
      ["a family history outside the list", { familyHistoryDiabetes: "GRANDPARENT" }],
      ["a boolean as text", { onBpTreatment: "yes" }],
      ["an empty body", {}],
    ])("rejects %s", async (_label, body) => {
      const patient = await makePatient({ fullName: "Invalid" });
      const res = await putProfile(patient.id, body);
      expect(res.status).toBe(400);
      expect(await prisma.riskProfile.count({ where: { patientId: patient.id } })).toBe(0);
    });

    test("is restricted to the assigned doctor", async () => {
      const patient = await makePatient({ fullName: "Mine" });
      expect((await getProfile(patient.id, "other")).status).toBe(403);
      expect((await putProfile(patient.id, FULL_PROFILE, "other")).status).toBe(403);
      expect((await getProfile(patient.id, "reception")).status).toBe(403);
      expect((await request.get(`/api/predictive/patients/${patient.id}/profile`)).status).toBe(401);
      expect((await getProfile(999999)).status).toBe(404);
      expect(await prisma.riskProfile.count({ where: { patientId: patient.id } })).toBe(0);
    });

    test("is refused for patients under 18, like the rest of the module", async () => {
      const child = await makePatient({ fullName: "Child", dateOfBirth: new Date(Date.now() - 10 * 365 * 24 * 3600 * 1000) });
      expect((await putProfile(child.id, FULL_PROFILE)).status).toBe(400);
    });

    test("a write is audit-logged without the profile values", async () => {
      const patient = await makePatient({ fullName: "Audited" });
      await putProfile(patient.id, FULL_PROFILE);
      let row = null;
      for (let i = 0; i < 20 && !row; i += 1) {
        row = await prisma.auditLog.findFirst({ where: { patientId: patient.id, method: "PUT" } });
        if (!row) await new Promise((resolve) => setTimeout(resolve, 50));
      }
      expect(row).toMatchObject({ action: "WRITE", route: "/api/predictive/patients/:patientId/profile", userId: ids.doctor, statusCode: 200 });
      expect(JSON.stringify(row)).not.toMatch(/SEDENTARY|waistCm/);
    });
  });

  describe("assessment with published scores", () => {
    test("without a profile or UACR every score is insufficient_data with named gaps, and conditions are unchanged", async () => {
      const patient = await makePatient({ fullName: "No Profile" });
      const res = await assess(patient.id);
      expect(res.status).toBe(201);
      expect(res.body.publishedScores.map((s) => s.id)).toEqual(["idrs", "kfre", "pce", "findrisc"]);
      res.body.publishedScores.forEach((s) => {
        expect(s.status).toBe("insufficient_data");
        expect(s.value).toBeNull();
      });
      expect(scoreOf(res.body, "idrs").missingInputs.map((m) => m.name)).toEqual(["waistCm", "physicalActivity", "familyHistoryDiabetes"]);
      expect(res.body.conditions.every((c) => c.publishedScore === undefined)).toBe(true);
    });

    test("the model service never receives profile values or UACR", async () => {
      const patient = await makePatient({ fullName: "Engine Safe" });
      await putProfile(patient.id, FULL_PROFILE);
      await addLabs(patient.id, [["CREAT", 2.5, "mg/dL"], ["UACR", 300, "mg/g"], ["GLU_F", 90, "mg/dL"]]);
      await assess(patient.id);
      const sent = Object.keys(engineCalls.at(-1).features);
      for (const forbidden of ["waistCm", "smokingStatus", "uacr", "hasDiabetes", "physicalActivity", "onBpTreatment", "familyHistoryDiabetes"]) {
        expect(sent).not.toContain(forbidden);
      }
    });

    test("a high IDRS lifts diabetes to medium but not to high, and records the inputs used", async () => {
      const patient = await makePatient({ fullName: "Screen Me" });
      await putProfile(patient.id, FULL_PROFILE);
      await addLabs(patient.id, [["GLU_F", 85, "mg/dL"]]);
      const res = await assess(patient.id);
      // age 60 (30) + waist 102 male (20) + sedentary (30) + both parents (20) = 100
      expect(scoreOf(res.body, "idrs")).toMatchObject({ status: "ok", value: 100, level: "high" });
      const diabetes = res.body.conditions.find((c) => c.key === "diabetes");
      expect(diabetes.category).toBe("medium");
      expect(diabetes.publishedScore).toMatchObject({ id: "idrs", category: "medium" });
      expect(res.body.inputs.provenance.waistCm).toMatchObject({ source: "profile" });
      expect(res.body.inputs.publishedInputs.waistCm).toBe(102);

      const stored = await prisma.riskAssessment.findUnique({ where: { id: res.body.id } });
      expect(JSON.parse(stored.results).publishedScores).toHaveLength(4);
    });

    test("IDRS is not applicable once known diabetes is recorded", async () => {
      const patient = await makePatient({ fullName: "Known DM" });
      await putProfile(patient.id, { ...FULL_PROFILE, hasDiabetes: true });
      const res = await assess(patient.id);
      expect(scoreOf(res.body, "idrs").status).toBe("not_applicable");
      expect(res.body.conditions.find((c) => c.key === "diabetes").publishedScore).toBeUndefined();
    });

    test("KFRE uses the newest UACR and raises kidney, and a missing UACR leaves it insufficient", async () => {
      const patient = await makePatient({ fullName: "CKD" });
      await addLabs(patient.id, [["CREAT", 2.5, "mg/dL"]]);
      const without = await assess(patient.id);
      expect(scoreOf(without.body, "kfre")).toMatchObject({ status: "insufficient_data", value: null });
      expect(scoreOf(without.body, "kfre").missingInputs.map((m) => m.name)).toEqual(["uacr"]);

      await addLabs(patient.id, [["UACR", 300, "mg/g"]]);
      const res = await assess(patient.id);
      const kfre = scoreOf(res.body, "kfre");
      // 60-year-old man, creatinine 2.5 -> CKD-EPI 2009 eGFR 26.9 (the guideline card uses CKD-EPI 2021, 28.7), uACR 300: 5-year risk 28.1% (independent Python calculation)
      expect(kfre).toMatchObject({ status: "ok", level: "high" });
      expect(kfre.details.egfr).toBe(26.9);
      expect(kfre.details.egfrEquation).toBe("CKD-EPI 2009");
      expect(kfre.value).toBe(28.1);
      expect(res.body.conditions.find((c) => c.key === "kidney").category).toBe("high");
      expect(res.body.inputs.provenance.uacr.source).toBe("lab");
    });

    test("a typed creatinine override feeds KFRE just as it feeds the guideline", async () => {
      const patient = await makePatient({ fullName: "Typed" });
      await addLabs(patient.id, [["CREAT", 0.9, "mg/dL"], ["UACR", 300, "mg/g"]]);
      expect(scoreOf((await assess(patient.id)).body, "kfre").status).toBe("not_applicable");
      expect(scoreOf((await assess(patient.id, { creatinine: 2.5 })).body, "kfre").status).toBe("ok");
    });

    test("PCE is computed only when every needed profile and lab value exists", async () => {
      const patient = await makePatient({ fullName: "Heart", gender: "FEMALE", dateOfBirth: new Date(Date.now() - 55.5 * 365.25 * 24 * 3600 * 1000) });
      await prisma.vitals.create({ data: { patientId: patient.id, recordedById: ids.doctor, systolicBp: 120, diastolicBp: 80, recordedAt: new Date() } });
      await addLabs(patient.id, [["CHOL", 213, "mg/dL"], ["HDL", 50, "mg/dL"]]);
      expect(scoreOf((await assess(patient.id)).body, "pce").missingInputs.map((m) => m.name)).toEqual(["onBpTreatment", "smokingStatus", "hasDiabetes"]);

      await putProfile(patient.id, { onBpTreatment: false, smokingStatus: "NEVER", hasDiabetes: false });
      const pce = scoreOf((await assess(patient.id)).body, "pce");
      expect(pce).toMatchObject({ status: "ok", value: 2.1, level: "low" });
      expect(pce.limits).toMatch(/South Asian/);
    });

    test("existing response fields are still present", async () => {
      const patient = await makePatient({ fullName: "Shape" });
      const res = await assess(patient.id);
      expect(Object.keys(res.body)).toEqual(
        expect.arrayContaining(["id", "createdAt", "inputs", "patientId", "mlAvailable", "mlError", "modelVersion", "topCategory", "conditions", "disclaimer", "publishedScores"]),
      );
    });
  });
});
