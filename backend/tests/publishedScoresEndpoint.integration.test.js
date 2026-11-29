// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// Published scores before an assessment (GET .../published-scores), stale flags on stored assessments, and the what-if single read.
const TEST_DB = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB ? describe : describe.skip;

if (TEST_DB && !/test/i.test(new URL(TEST_DB).pathname)) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'");
}
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  process.env.CLIENT_URL = "http://localhost:5173";
  process.env.RISK_ENGINE_URL = "http://risk-engine.test";
}

const realFetch = global.fetch;

const mlOk = (condition, probability) => ({
  condition,
  label: condition,
  status: "ok",
  probability,
  prevalence: 0.3,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "t", cvAuc: 0.8, caveat: "c" },
});

const PROFILE = {
  smokingStatus: "NEVER",
  familyHistoryDiabetes: "BOTH_PARENTS",
  waistCm: 102,
  physicalActivity: "SEDENTARY",
  onBpTreatment: false,
  hasDiabetes: false,
};

describeDb("published scores before an assessment (integration)", () => {
  let f;
  let patient;
  let fetchCalls;

  const publishedScores = (patientId = patient.id, who = "doctor") => f.request.get(`/api/predictive/patients/${patientId}/published-scores`).set(f.auth(who));
  const assess = (overrides) => f.request.post(`/api/predictive/patients/${patient.id}/assess`).set(f.auth("doctor")).send(overrides ? { overrides } : {});
  const scoreOf = (body, id) => body.publishedScores.find((s) => s.id === id);
  const counts = async () => ({
    assessments: await f.prisma.riskAssessment.count(),
    alerts: await f.prisma.alert.count(),
    audits: await f.prisma.auditLog.count({ where: { action: { contains: "RISK" } } }),
  });

  const stubEngine = () => {
    fetchCalls = [];
    global.fetch = jest.fn(async (url, init) => {
      fetchCalls.push({ url, body: init?.body });
      return { ok: true, status: 200, json: async () => ({ modelVersion: "v1", ignoredFields: [], results: [mlOk("diabetes", 0.1), mlOk("heart", 0.1), mlOk("kidney", 0.1)] }) };
    });
  };

  beforeAll(async () => {
    f = await require("./helpers/predictiveFixtures").createFixtures();
  });
  afterAll(async () => {
    global.fetch = realFetch;
    await f.prisma.$disconnect();
  });
  beforeEach(async () => {
    stubEngine();
    await f.prisma.riskAssessment.deleteMany();
    await f.prisma.alert.deleteMany();
    await f.prisma.riskProfile.deleteMany();
    await f.prisma.labResult.deleteMany();
    await f.prisma.labReport.deleteMany();
    await f.prisma.vitals.deleteMany();
    patient = await f.makePatient({ fullName: "Preview Patient" });
  });

  describe("GET /patients/:patientId/published-scores", () => {
    test("returns the four scores from the record and profile without calling the engine, saving anything or raising an alert", async () => {
      await f.prisma.riskProfile.create({ data: { patientId: patient.id, ...PROFILE, updatedById: f.ids.doctor } });
      await f.addLab(patient.id, "CREAT", 2.5, f.daysAgo(10));
      await f.addLab(patient.id, "UACR", 300, f.daysAgo(10));
      const before = await counts();

      const res = await publishedScores();
      expect(res.status).toBe(200);
      expect(res.body.saved).toBe(false);
      expect(res.body.publishedScores.map((s) => s.id)).toEqual(["idrs", "kfre", "pce", "findrisc"]);
      expect(scoreOf(res.body, "kfre")).toMatchObject({ status: "ok", level: "high", stale: false });
      expect(scoreOf(res.body, "idrs")).toMatchObject({ status: "ok", value: 100 });
      expect(fetchCalls).toEqual([]);
      expect(await counts()).toEqual(before);
    });

    test("FINDRISC is worked out from the profile answers and a BMI derived from weight and height, and does not move the diabetes category", async () => {
      const p = await f.makePatient({ fullName: "Findrisc Patient", heightCm: 170 });
      await f.addVitals(p.id, f.daysAgo(2), { weightKg: 80 });
      await f.prisma.riskProfile.create({
        data: {
          patientId: p.id,
          updatedById: f.ids.doctor,
          waistCm: 102,
          hasDiabetes: false,
          activeThirtyMinDaily: false,
          fruitVegDaily: true,
          everOnBpMedication: false,
          everHighGlucose: true,
          familyHistoryDiabetesDegree: "SECOND_DEGREE",
        },
      });

      const res = await publishedScores(p.id);
      expect(res.status).toBe(200);
      // man born 1966 (age 60): age 3 + BMI 27.7 -> 1 + waist 102 -> 3 + inactive 2 + vegetables 0 + BP medicine 0 + high glucose 5 + second-degree relative 3 = 17
      const findrisc = scoreOf(res.body, "findrisc");
      expect(findrisc).toMatchObject({ status: "ok", value: 17, level: "high" });
      expect(findrisc.details).toMatchObject({ tenYearRiskPercent: 33, points: { bmi: 1, waist: 3, highGlucose: 5, familyHistory: 3 } });

      const assessed = await f.request.post(`/api/predictive/patients/${p.id}/assess`).set(f.auth("doctor")).send({});
      expect(assessed.status).toBe(201);
      const diabetes = assessed.body.conditions.find((c) => c.key === "diabetes");
      expect(diabetes.publishedScore?.id).not.toBe("findrisc");
    });

    test("a BMI built from a weight older than a year is flagged old on FINDRISC, and the value is kept", async () => {
      const p = await f.makePatient({ fullName: "Old Weight", heightCm: 170 });
      await f.addVitals(p.id, f.daysAgo(500), { weightKg: 80 });
      await f.prisma.riskProfile.create({
        data: { patientId: p.id, updatedById: f.ids.doctor, waistCm: 90, hasDiabetes: false, activeThirtyMinDaily: true, fruitVegDaily: true, everOnBpMedication: false, everHighGlucose: false, familyHistoryDiabetesDegree: "NONE" },
      });
      const findrisc = scoreOf((await publishedScores(p.id)).body, "findrisc");
      expect(findrisc.status).toBe("ok");
      expect(findrisc).toMatchObject({ stale: true });
      expect(findrisc.staleInputs.map((i) => i.name)).toEqual(["bmi"]);
    });

    test("without weight and height there is no BMI, so FINDRISC names it as missing instead of guessing", async () => {
      await f.prisma.riskProfile.create({ data: { patientId: patient.id, updatedById: f.ids.doctor, waistCm: 90, hasDiabetes: false, activeThirtyMinDaily: true, fruitVegDaily: true, everOnBpMedication: false, everHighGlucose: false, familyHistoryDiabetesDegree: "NONE" } });
      const findrisc = scoreOf((await publishedScores()).body, "findrisc");
      expect(findrisc).toMatchObject({ status: "insufficient_data", value: null });
      expect(findrisc.missingInputs.map((m) => m.name)).toEqual(["bmi"]);
    });

    test("gives exactly the scores an assessment of the same record stores", async () => {
      await f.prisma.riskProfile.create({ data: { patientId: patient.id, ...PROFILE, updatedById: f.ids.doctor } });
      await f.addLab(patient.id, "CREAT", 2.5, f.daysAgo(10));
      await f.addLab(patient.id, "UACR", 300, f.daysAgo(500));
      await f.addVitals(patient.id, f.daysAgo(3), { systolicBp: 150, diastolicBp: 90 });
      await f.addLab(patient.id, "CHOL", 210, f.daysAgo(30));
      await f.addLab(patient.id, "HDL", 45, f.daysAgo(30));

      const preview = await publishedScores();
      const assessed = await assess();
      expect(assessed.status).toBe(201);
      expect(preview.body.publishedScores).toEqual(assessed.body.publishedScores);
      expect(preview.body.publishedInputs).toEqual(assessed.body.inputs.publishedInputs);
    });

    test("flags the old UACR on the preview and on the stored assessment, and a stale KFRE still raises the kidney card", async () => {
      await f.addLab(patient.id, "CREAT", 2.5, f.daysAgo(10));
      await f.addLab(patient.id, "UACR", 300, f.daysAgo(500));

      const kfre = scoreOf((await publishedScores()).body, "kfre");
      expect(kfre).toMatchObject({ status: "ok", stale: true });
      expect(kfre.staleInputs.map((i) => i.name)).toEqual(["uacr"]);
      expect(kfre.inputDates.creatinine.stale).toBe(false);
      expect(kfre.staleNote).toMatch(/urine albumin-to-creatinine ratio/);

      const res = await assess();
      expect(scoreOf(res.body, "kfre")).toMatchObject({ stale: true, value: kfre.value });
      const kidney = res.body.conditions.find((c) => c.key === "kidney");
      expect(kidney.category).toBe("high");
      expect(kidney.publishedScore).toMatchObject({ id: "kfre", stale: true });
      // the stored row carries the same flag
      const stored = JSON.parse((await f.prisma.riskAssessment.findFirst()).results);
      expect(stored.publishedScores.find((s) => s.id === "kfre").stale).toBe(true);
    });

    test("a creatinine typed for the assessment is current (no date), so only dated inputs can make a score stale", async () => {
      await f.addLab(patient.id, "CREAT", 0.9, f.daysAgo(800));
      await f.addLab(patient.id, "UACR", 300, f.daysAgo(5));
      expect(scoreOf((await publishedScores()).body, "kfre").status).toBe("not_applicable");

      const res = await assess({ creatinine: 2.5 });
      const kfre = scoreOf(res.body, "kfre");
      expect(kfre).toMatchObject({ status: "ok", stale: false });
      expect(kfre.inputDates.creatinine).toBeUndefined();
      expect(kfre.inputDates.uacr).toMatchObject({ source: "lab", stale: false });
    });

    test("an empty record gives four scores that name what is missing, none stale", async () => {
      const res = await publishedScores();
      expect(res.status).toBe(200);
      res.body.publishedScores.forEach((s) => expect(s).toMatchObject({ status: "insufficient_data", value: null, stale: false }));
    });

    test("only the assigned doctor, only adults, and only doctors", async () => {
      expect((await publishedScores(patient.id, "otherDoctor")).status).toBe(403);
      expect((await publishedScores(patient.id, "reception")).status).toBe(403);
      expect((await publishedScores(patient.id, "student")).status).toBe(403);
      expect((await publishedScores(patient.id, "admin")).status).toBe(403);
      expect((await f.request.get(`/api/predictive/patients/${patient.id}/published-scores`)).status).toBe(401);
      const child = await f.makePatient({ fullName: "Child", dateOfBirth: new Date(Date.now() - 5 * 365 * 86_400_000) });
      expect((await publishedScores(child.id)).status).toBe(400);
      expect((await publishedScores(999999)).status).toBe(404);
      expect((await publishedScores("abc")).status).toBe(400);
    });

    test("updating the profile changes the next preview", async () => {
      expect(scoreOf((await publishedScores()).body, "idrs").status).toBe("insufficient_data");
      const put = await f.request.put(`/api/predictive/patients/${patient.id}/profile`).set(f.auth("doctor")).send(PROFILE);
      expect(put.status).toBe(200);
      expect(scoreOf((await publishedScores()).body, "idrs")).toMatchObject({ status: "ok", value: 100 });
    });
  });

  describe("what-if reads the record once and skips the profile and UACR", () => {
    const buildService = () => require("../services/riskInputService");

    test("buildInputs from a shared record is identical to a fresh build, for the record and for a scenario", async () => {
      const { buildInputs, loadRecord } = buildService();
      await f.prisma.riskProfile.create({ data: { patientId: patient.id, ...PROFILE, updatedById: f.ids.doctor } });
      await f.addLab(patient.id, "CREAT", 1.4, f.daysAgo(20));
      await f.addLab(patient.id, "GLU_F", 140, f.daysAgo(20));
      await f.addVitals(patient.id, f.daysAgo(2), { systolicBp: 150, diastolicBp: 95, weightKg: 82 });
      const row = await f.prisma.patient.findUnique({ where: { id: patient.id } });
      const changes = { glucose: 99, systolicBp: 120 };

      const record = await loadRecord(row, { published: false });
      for (const overrides of [{}, changes]) {
        const fresh = await buildInputs(row, overrides);
        const shared = await buildInputs(row, overrides, { record });
        // everything the model, the guidelines and the what-if diff read is identical
        expect(shared.features).toEqual(fresh.features);
        expect(shared.guidelineInputs).toEqual(fresh.guidelineInputs);
        expect(shared.guidelineDates).toEqual(fresh.guidelineDates);
        expect(shared.heightCm).toBe(fresh.heightCm);
        expect(shared.weightKg).toBe(fresh.weightKg);
        // the only differences are the published-score parts the shared record never loaded
        expect(shared.publishedInputs).toBeNull();
        expect(shared.publishedInputDates).toBeNull();
        expect(fresh.publishedInputs).not.toBeNull();
      }
    });

    test("a what-if runs the profile and UACR queries zero times and reads each other lab once", async () => {
      await f.addLab(patient.id, "UACR", 300, f.daysAgo(5));
      await f.addLab(patient.id, "GLU_F", 140, f.daysAgo(5));
      const profileSpy = jest.spyOn(f.prisma.riskProfile, "findUnique");
      const labSpy = jest.spyOn(f.prisma.labResult, "findFirst");
      try {
        const res = await f.request.post(`/api/predictive/patients/${patient.id}/what-if`).set(f.auth("doctor")).send({ changes: { glucose: 99 } });
        expect(res.status).toBe(200);
        expect(res.body.available).toBe(true);
        expect(profileSpy).not.toHaveBeenCalled();
        const codes = labSpy.mock.calls.map(([args]) => args.where.testCode);
        expect(codes).not.toContain("UACR");
        // one read per lab code, not two
        expect(new Set(codes).size).toBe(codes.length);
        // the model got the record on one side and the scenario on the other
        const sent = fetchCalls.map((c) => JSON.parse(c.body).features.glucose).sort((a, b) => a - b);
        expect(sent).toEqual([99, 140]);
      } finally {
        profileSpy.mockRestore();
        labSpy.mockRestore();
      }
    });

    test("an assessment and a published-scores preview still read the profile and UACR", async () => {
      await f.addLab(patient.id, "UACR", 300, f.daysAgo(5));
      const profileSpy = jest.spyOn(f.prisma.riskProfile, "findUnique");
      const labSpy = jest.spyOn(f.prisma.labResult, "findFirst");
      try {
        expect((await publishedScores()).status).toBe(200);
        expect(profileSpy).toHaveBeenCalledTimes(1);
        expect(labSpy.mock.calls.map(([args]) => args.where.testCode)).toContain("UACR");
      } finally {
        profileSpy.mockRestore();
        labSpy.mockRestore();
      }
    });
  });
});
