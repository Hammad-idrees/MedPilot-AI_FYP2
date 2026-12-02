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

describeDb("clinic dashboard (integration)", () => {
  let f;
  const get = (who) => f.request.get("/api/predictive/dashboard").set(who ? f.auth(who) : {});
  const find = (list, text) => list.find((r) => r.label.includes(text));
  const addBp = (patientId, systolicBp, diastolicBp, ago = 20) => f.addVitals(patientId, f.daysAgo(ago), { systolicBp, diastolicBp });
  const diabetic = async (hba1c) => {
    const patient = await f.makePatient();
    await f.prisma.riskProfile.create({ data: { patientId: patient.id, hasDiabetes: true } });
    if (hba1c) await f.addLab(patient.id, "HBA1C", hba1c.value, f.daysAgo(hba1c.ago));
    return patient;
  };
  const assess = (patientId, topCategory) =>
    f.prisma.riskAssessment.create({ data: { patientId, doctorId: f.ids.doctor, inputs: "{}", results: "{}", topCategory, settingsVersion: 0 } });

  beforeAll(async () => {
    f = await require("./helpers/predictiveFixtures").createFixtures();

    // Doctor A, 17 adults
    for (let i = 0; i < 5; i += 1) await diabetic({ value: 6.5, ago: 30 });
    for (let i = 0; i < 2; i += 1) await diabetic({ value: 7.6, ago: 30 });
    await diabetic(null); // diabetes recorded, never tested
    await diabetic({ value: 6.2, ago: 500 }); // tested, but not in the last 12 months
    for (let i = 0; i < 6; i += 1) await addBp((await f.makePatient()).id, 124, 76);
    for (let i = 0; i < 2; i += 1) await addBp((await f.makePatient()).id, 150, 96);
    // Doctor A, a child: left out of everything
    await f.makePatient({ dateOfBirth: new Date(Date.now() - 9 * 365 * 86_400_000) });

    // Doctor B, 3 adults
    for (let i = 0; i < 3; i += 1) await addBp((await f.makePatient({ assignedDoctorId: f.ids.otherDoctor })).id, 150, 96);

    const mine = await f.prisma.patient.findMany({ where: { assignedDoctorId: f.ids.doctor }, orderBy: { id: "asc" }, take: 3 });
    await assess(mine[0].id, "high");
    await assess(mine[1].id, "high");
    await assess(mine[2].id, "low");
    await f.prisma.followUp.createMany({
      data: [mine[0], mine[0], mine[1]].map((p) => ({ patientId: p.id, createdById: f.ids.doctor, assigneeId: f.ids.doctor, task: "t", dueDate: f.daysAgo(3) })),
    });
    // one completed and one future follow-up must not count
    await f.prisma.followUp.createMany({
      data: [
        { patientId: mine[2].id, createdById: f.ids.doctor, assigneeId: f.ids.doctor, task: "t", dueDate: f.daysAgo(3), status: "DONE" },
        { patientId: mine[2].id, createdById: f.ids.doctor, assigneeId: f.ids.doctor, task: "t", dueDate: new Date(Date.now() + 5 * 86_400_000) },
      ],
    });
  });

  afterAll(async () => {
    await f.prisma.$disconnect();
  });

  describe("access", () => {
    test.each(["student", "reception"])("%s gets 403", async (who) => {
      expect((await get(who)).status).toBe(403);
    });

    test("no token gets 401", async () => {
      expect((await get()).status).toBe(401);
    });
  });

  describe("the doctor's view", () => {
    let res;
    beforeAll(async () => {
      res = await get("doctor");
    });

    test("covers only the doctor's own adult patients and says what was left out", () => {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ scope: "assigned", patientCount: 17, excludedUnderAge: { value: 1, suppressed: false }, truncated: false });
      expect(res.body.suppression).toEqual({ applied: false, minimumGroup: 5 });
    });

    test("control rates carry their numerator, denominator and basis", () => {
      const { glycaemia } = res.body;
      expect(glycaemia.denominator).toBe(9);
      expect(find(glycaemia.below, "below 7%")).toMatchObject({ numerator: 5, denominator: 9, suppressed: false });
      expect(find(glycaemia.below, "below 8%")).toMatchObject({ numerator: 7, denominator: 9 });
      expect(find(glycaemia.below, "below 7%").basis).toMatch(/last 12 months/);
    });

    test("a patient with no HbA1c, or only an old one, is in 'no recent HbA1c' and not in 'controlled'", () => {
      const { glycaemia } = res.body;
      expect(glycaemia.noRecentHbA1c).toMatchObject({ numerator: 2, denominator: 9 });
      // 5 + 2 patients have a recent result; the never-tested and the 500-day-old 6.2% are not among the controlled
      expect(find(glycaemia.below, "below 8%").numerator).toBe(7);
    });

    test("blood pressure control is counted among patients with a recent reading", () => {
      const { bloodPressure } = res.body;
      expect(bloodPressure.denominator).toBe(8);
      expect(find(bloodPressure.controlled, "below 140/90")).toMatchObject({ numerator: 6, denominator: 8 });
      expect(bloodPressure.noRecentReading).toMatchObject({ numerator: 9, denominator: 17 });
    });

    test("risk categories, open care gaps and overdue follow-ups", () => {
      const cells = Object.fromEntries(res.body.riskCategories.map((c) => [c.category, c.count]));
      expect(cells).toEqual({ high: 2, medium: 0, low: 1, unknown: 0, never_assessed: 14 });
      const hba1cRule = res.body.careGaps.find((g) => g.ruleId === "hba1c-monitoring");
      expect(hba1cRule.applies).toBe(9);
      expect(hba1cRule.overdue.numerator).toBeGreaterThanOrEqual(2);
      expect(res.body.overdueFollowUps).toEqual({ followUps: { value: 3, suppressed: false }, patients: { value: 2, suppressed: false } });
    });

    test("the model-performance headline says 'not enough data yet' and no recalibration is active", () => {
      const byKey = Object.fromEntries(res.body.modelPerformance.conditions.map((c) => [c.key, c]));
      expect(byKey.diabetes).toMatchObject({ supported: true, status: "not_enough_data", message: "Not enough data yet." });
      expect(byKey.heart).toMatchObject({ supported: false });
      expect(res.body.recalibration).toEqual({ anyActive: false, active: [] });
    });

    test("it contains no patient names or identifiers", () => {
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/Patient Number|35202-|patientId|fullName|cnic|dateOfBirth/i);
    });
  });

  describe("another doctor", () => {
    test("sees only their own patients, never the first doctor's", async () => {
      const res = await get("otherDoctor");
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ scope: "assigned", patientCount: 3 });
      expect(res.body.glycaemia.denominator).toBe(0);
      expect(find(res.body.glycaemia.below, "below 7%").rate).toBeNull();
      expect(res.body.bloodPressure.denominator).toBe(3);
    });
  });

  describe("the administrator's clinic-wide view", () => {
    let res;
    beforeAll(async () => {
      res = await get("admin");
    });

    test("covers every adult patient in the clinic as aggregates", () => {
      expect(res.status).toBe(200);
      expect(res.body).toMatchObject({ scope: "clinic", patientCount: 20 });
      // one minor is a group of one: it is hidden, not reported
      expect(res.body.excludedUnderAge).toEqual({ value: null, suppressed: true });
      expect(res.body.suppression).toEqual({ applied: true, minimumGroup: 5 });
    });

    test("groups of fewer than 5 are hidden, and so are rates whose remainder is under 5", () => {
      // 5 of 9 diabetes patients are below 7%: the 4 who are not would be a small group
      const below7 = find(res.body.glycaemia.below, "below 7%");
      expect(below7).toMatchObject({ suppressed: true, numerator: null, denominator: null, rate: null });
      expect(find(res.body.glycaemia.below, "below 8%").suppressed).toBe(true);
      expect(res.body.glycaemia.noRecentHbA1c.suppressed).toBe(true);
    });

    test("a rate with every group of at least 5 is shown", () => {
      // 11 patients with a reading: 6 under 140/90 and 5 not
      expect(find(res.body.bloodPressure.controlled, "below 140/90")).toMatchObject({ suppressed: false, numerator: 6, denominator: 11 });
    });

    test("small counts of follow-ups and risk categories are hidden", () => {
      expect(res.body.overdueFollowUps).toEqual({ followUps: { value: null, suppressed: true }, patients: { value: null, suppressed: true } });
      const high = res.body.riskCategories.find((c) => c.category === "high");
      expect(high).toEqual({ category: "high", count: null, suppressed: true });
      // the hidden cells add up to 3 patients, which would show as 20 minus the shown 17: the shown cell is hidden as well
      const never = res.body.riskCategories.find((c) => c.category === "never_assessed");
      expect(never).toEqual({ category: "never_assessed", count: null, suppressed: true });
      expect(res.body.riskCategories.every((c) => c.suppressed)).toBe(true);
    });

    test("a group size shown beside the rates follows the same rule, so the total minus it cannot reveal a hidden count", () => {
      // 20 patients, 11 with a reading: the 9 without are a group of 9, so both numbers may be shown
      expect(res.body.bloodPressure.denominator).toBe(11);
      expect(res.body.glycaemia.denominator).toBe(9);
    });

    test("the performance headline does not show a count under 5", () => {
      const diabetes = res.body.modelPerformance.conditions.find((c) => c.key === "diabetes");
      expect(diabetes).toMatchObject({ patientsWithFollowUp: null, suppressed: true, status: "not_enough_data" });
    });

    test("no patient name, id, CNIC or date of birth appears anywhere in the response", async () => {
      const patients = await f.prisma.patient.findMany({ select: { id: true } });
      const text = JSON.stringify(res.body);
      expect(text).not.toMatch(/Patient Number|35202-|patientId|fullName|cnic|dateOfBirth|phone/i);
      expect(text).not.toMatch(/"id"\s*:/);
      expect(patients.length).toBeGreaterThan(0);
    });
  });

  describe("recalibration status and the injected clock", () => {
    test("an ACTIVE recalibration is reported", async () => {
      await f.prisma.riskRecalibration.create({
        data: { condition: "diabetes", kind: "intercept", intercept: -0.3, slope: 1, nEvents: 40, nNonEvents: 60, details: "{}", status: "ACTIVE" },
      });
      const res = await get("doctor");
      expect(res.body.recalibration).toEqual({ anyActive: true, active: [{ condition: "diabetes", kind: "intercept" }] });
    });

    test("results older than 12 months at the injected time are not counted as recent", async () => {
      const { dashboard } = require("../services/clinicDashboardService");
      const later = new Date(Date.now() + 400 * 86_400_000);
      const view = await dashboard({ id: f.ids.doctor, role: "DOCTOR" }, later);
      expect(view.asOf).toBe(later.toISOString());
      expect(find(view.glycaemia.below, "below 7%")).toMatchObject({ numerator: 0 });
      expect(view.glycaemia.noRecentHbA1c.numerator).toBe(view.glycaemia.denominator);
    });
  });

  test("a doctor with no patients gets zeros rather than an error", async () => {
    await f.prisma.patient.updateMany({ where: { assignedDoctorId: f.ids.otherDoctor }, data: { assignedDoctorId: null } });
    const res = await get("otherDoctor");
    expect(res.status).toBe(200);
    expect(res.body.patientCount).toBe(0);
    expect(res.body.overdueFollowUps.followUps.value).toBe(0);
  });
});
