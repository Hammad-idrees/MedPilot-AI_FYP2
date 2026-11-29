// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// POST /api/decision-support/patients/:patientId/treatment-comparison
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

describeDb("treatment comparison (integration)", () => {
  let f;
  let patient;

  const compare = (body, patientId = patient.id, who = "doctor") => f.request.post(`/api/decision-support/patients/${patientId}/treatment-comparison`).set(f.auth(who)).send(body);
  const itemOf = (res, id) => res.body.items.find((i) => i.regimenId === id);
  const counts = async () => ({
    assessments: await f.prisma.riskAssessment.count(),
    alerts: await f.prisma.alert.count(),
    prescriptions: await f.prisma.prescriptionRecord.count(),
    followUps: await f.prisma.followUp.count(),
  });

  beforeAll(async () => {
    f = await require("./helpers/predictiveFixtures").createFixtures();
  });
  afterAll(async () => {
    await f.prisma.$disconnect();
  });
  beforeEach(async () => {
    await f.prisma.labResult.deleteMany();
    await f.prisma.labReport.deleteMany();
    await f.prisma.vitals.deleteMany();
    patient = await f.makePatient({ fullName: "Comparison Patient" });
  });

  describe("type 2 diabetes", () => {
    test("projects each regimen from the newest HbA1c, with safety status and the standing caveats", async () => {
      await f.addLab(patient.id, "HBA1C", 8.5, f.daysAgo(10));
      await f.addLab(patient.id, "HBA1C", 9.9, f.daysAgo(300)); // an older result must not be used
      const res = await compare({ conditionId: "type2-diabetes" });
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ matched: true, guidelineId: "type2-diabetes", measure: "hba1c" });
      expect(res.body.baseline).toMatchObject({ value: 8.5, stale: false });
      const sglt2 = itemOf(res, "sglt2-add-on");
      expect(sglt2.projected.mean).toBeCloseTo(7.81, 2);
      expect(sglt2.goal.status).toBe("misses");
      expect(sglt2.estimate.source.url).toMatch(/^https:/);
      res.body.items.forEach((i) => expect(["clear", "caution", "blocked", "unchecked"]).toContain(i.safety.status));
      expect(res.body.disclaimer).toMatch(/not a prediction for this patient/i);
      expect(res.body.reviewStatus.reviewed).toBe(false);
    });

    test("a drug the patient already takes gets no projection, and the other regimens still do", async () => {
      const taking = await f.makePatient({ fullName: "Takes Metformin", currentMedications: "Metformin 1000 mg" });
      await f.addLab(taking.id, "HBA1C", 8.5, f.daysAgo(10));
      const res = await compare({ conditionId: "type2-diabetes" }, taking.id);
      expect(res.status).toBe(200);
      const met = itemOf(res, "metformin-first-line");
      expect(met.projected).toBeNull();
      expect(met.notes.join(" ")).toMatch(/already takes metformin/i);
      expect(itemOf(res, "sglt2-add-on").projected.mean).toBeCloseTo(7.81, 2);
      expect(res.body.assumptions.join(" ")).toMatch(/without these drugs/i);
    });

    test("an HbA1c already under 7% is not projected downward", async () => {
      await f.addLab(patient.id, "HBA1C", 6.4, f.daysAgo(10));
      const res = await compare({ conditionId: "type2-diabetes" });
      expect(res.status).toBe(200);
      res.body.items.forEach((i) => expect(i.projected).toBeNull());
    });

    test("no HbA1c on record: 200, the missing result is named and nothing is projected", async () => {
      const res = await compare({ conditionId: "type2-diabetes" });
      expect(res.status).toBe(200);
      expect(res.body.baseline).toBeNull();
      expect(res.body.missing.map((m) => m.name)).toEqual(["hba1c"]);
      res.body.items.forEach((i) => expect(i.projected).toBeNull());
    });

    test("an old HbA1c is flagged stale but used", async () => {
      await f.addLab(patient.id, "HBA1C", 8, f.daysAgo(500));
      const res = await compare({ conditionId: "type2-diabetes" });
      expect(res.body.baseline.stale).toBe(true);
      expect(itemOf(res, "sglt2-add-on").projected).not.toBeNull();
    });
  });

  describe("hypertension and dyslipidaemia", () => {
    test("blood pressure comes from the newest reading, and the two-drug start has no estimate", async () => {
      await f.addVitals(patient.id, f.daysAgo(40), { systolicBp: 180, diastolicBp: 110 });
      await f.addVitals(patient.id, f.daysAgo(3), { systolicBp: 150, diastolicBp: 95 });
      const res = await compare({ conditionId: "hypertension" });
      expect(res.status).toBe(200);
      expect(res.body.baseline).toMatchObject({ systolic: 150, diastolic: 95 });
      expect(itemOf(res, "acei-or-arb").projected.systolic).toBeCloseTo(140.9, 1);
      expect(itemOf(res, "dual-start")).toMatchObject({ estimate: null, projected: null });
      expect(itemOf(res, "dual-start").unknownReason).toMatch(/verified/i);
    });

    test("LDL projection and event estimate", async () => {
      await f.addLab(patient.id, "LDL", 160, f.daysAgo(30));
      const res = await compare({ conditionId: "dyslipidaemia" });
      expect(res.status).toBe(200);
      expect(itemOf(res, "statin-high").projected.atMost).toBeCloseTo(80, 0);
      expect(itemOf(res, "statin-moderate").eventReduction.low).toBeCloseTo(0.265, 2);
    });
  });

  describe("access and validation", () => {
    test("only the assigned doctor", async () => {
      expect((await compare({ conditionId: "hypertension" }, patient.id, "otherDoctor")).status).toBe(403);
      for (const who of ["reception", "student", "admin"]) expect((await compare({ conditionId: "hypertension" }, patient.id, who)).status).toBe(403);
      expect((await f.request.post(`/api/decision-support/patients/${patient.id}/treatment-comparison`).send({ conditionId: "hypertension" })).status).toBe(401);
    });

    test("unknown patient 404, bad id 400, a child 400", async () => {
      expect((await compare({ conditionId: "hypertension" }, 999999)).status).toBe(404);
      expect((await compare({ conditionId: "hypertension" }, "abc")).status).toBe(400);
      const child = await f.makePatient({ fullName: "Child", dateOfBirth: new Date(Date.now() - 6 * 365 * 86_400_000) });
      expect((await compare({ conditionId: "hypertension" }, child.id)).status).toBe(400);
    });

    test("only the three comparable guidelines, and bad bodies are refused", async () => {
      expect((await compare({ conditionId: "asthma" })).status).toBe(400);
      expect((await compare({})).status).toBe(400);
      expect((await compare({ conditionId: "Hypertension; DROP" })).status).toBe(400);
      expect((await compare({ conditionId: "hypertension", isPregnant: "yes" })).status).toBe(400);
    });

    test("a pregnant patient gets the plan's 'withheld' answer, not numbers", async () => {
      const woman = await f.makePatient({ fullName: "Pregnant Woman", gender: "FEMALE", dateOfBirth: new Date("1996-05-01") });
      await f.addVitals(woman.id, f.daysAgo(2), { systolicBp: 150, diastolicBp: 95 });
      const res = await compare({ conditionId: "hypertension", isPregnant: true }, woman.id);
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ matched: false, withheld: { code: "PREGNANT" } });
      expect(res.body.items).toBeUndefined();
    });

    test("a woman who could be pregnant, with the question unanswered, is told it was not asked", async () => {
      const woman = await f.makePatient({ fullName: "Unasked Woman", gender: "FEMALE", dateOfBirth: new Date("1996-05-01") });
      const res = await compare({ conditionId: "hypertension" }, woman.id);
      expect(res.status).toBe(200);
      expect(res.body.notes.join(" ")).toMatch(/pregnan/i);
    });

    test("it reads the record and writes nothing", async () => {
      await f.addLab(patient.id, "HBA1C", 8, f.daysAgo(5));
      const before = await counts();
      await compare({ conditionId: "type2-diabetes" });
      expect(await counts()).toEqual(before);
    });

    test("the response carries no patient identifiers", async () => {
      await f.addLab(patient.id, "HBA1C", 8, f.daysAgo(5));
      const text = JSON.stringify((await compare({ conditionId: "type2-diabetes" })).body);
      expect(text).not.toMatch(/Comparison Patient/);
      expect(text).not.toMatch(/35202-/);
    });
  });
});
