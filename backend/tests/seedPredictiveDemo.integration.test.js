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

const PASSWORD = "Demo-Password-123";

describeDb("predictive demo seed (integration)", () => {
  let prisma;
  let request;
  let seedDemo;
  let seedPredictiveDemo;
  let removePredictiveDemo;
  let doctorToken;
  let otherPatientCount;

  const counts = async () => ({
    patients: await prisma.patient.count(),
    profiles: await prisma.riskProfile.count(),
    labReports: await prisma.labReport.count(),
    labResults: await prisma.labResult.count(),
    vitals: await prisma.vitals.count(),
    prescriptions: await prisma.prescriptionRecord.count(),
    alerts: await prisma.alert.count(),
    assessments: await prisma.riskAssessment.count(),
    recalibrations: await prisma.riskRecalibration.count(),
  });
  const { PREDICTIVE_PATIENTS } = require("../database/predictiveDemoData");
  const patientByNote = async (note) => {
    const spec = PREDICTIVE_PATIENTS.find((p) => p.note === note);
    return prisma.patient.findFirst({ where: { cnic: spec.cnic } });
  };
  const get = (path) => request.get(`/api/predictive${path}`).set({ Authorization: `Bearer ${doctorToken}` });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    ({ seedDemo } = require("../database/seedDemo"));
    ({ seedPredictiveDemo, removePredictiveDemo } = require("../database/seedPredictiveDemo"));
    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","FollowUp","LabResult","LabReport","Vitals","Visit","PrescriptionRecord","DiagnosisReport","RiskAssessment","RiskProfile","RiskRecalibration","Patient","Session","User","DoctorProfile","ReceptionistProfile","ReferenceRange" RESTART IDENTITY CASCADE',
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("refuses to run without the main demo seed", async () => {
    await expect(seedPredictiveDemo()).rejects.toThrow(/main demo seed/i);
    expect(await prisma.patient.count()).toBe(0);
  });

  test("refuses to run in production, with nothing written", async () => {
    await seedDemo({ password: PASSWORD });
    otherPatientCount = await prisma.patient.count();
    const before = await counts();
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(seedPredictiveDemo()).rejects.toThrow(/production/i);
    } finally {
      process.env.NODE_ENV = previous;
    }
    expect(await counts()).toEqual(before);
  });

  describe("first run", () => {
    let before;
    let result;
    beforeAll(async () => {
      before = await counts();
      result = await seedPredictiveDemo();
    });

    test("creates the five fictional patients, flagged demo and assigned to the demo doctor", async () => {
      expect(result.patients.map((p) => p.created)).toEqual([true, true, true, true, true]);
      const after = await counts();
      expect(after.patients - before.patients).toBe(5);
      const doctor = await prisma.user.findFirst({ where: { email: "doctor@demo.medpilot.local" } });
      const mine = await Promise.all(PREDICTIVE_PATIENTS.map((p) => prisma.patient.findFirst({ where: { cnic: p.cnic } })));
      expect(mine.every((p) => p && p.isDemo && p.assignedDoctorId === doctor.id)).toBe(true);
      expect(PREDICTIVE_PATIENTS.every((p) => p.cnic.startsWith("99998-"))).toBe(true);
      doctorToken = await require("./helpers/session").tokenFor(prisma, doctor.id);
    });

    test("adds risk profiles, labs, vitals and prescriptions, and nothing else", async () => {
      const after = await counts();
      expect(after.profiles - before.profiles).toBe(4);
      expect(after.vitals - before.vitals).toBeGreaterThanOrEqual(13);
      expect(after.labResults - before.labResults).toBeGreaterThanOrEqual(30);
      expect(after.prescriptions - before.prescriptions).toBe(4);
    });

    test("creates no risk assessments, no recalibrations and no alerts", async () => {
      const after = await counts();
      expect(after.assessments).toBe(before.assessments);
      expect(after.recalibrations).toBe(before.recalibrations);
      expect(after.alerts).toBe(before.alerts);
    });

    test("leaves the other demo patients alone", async () => {
      expect((await prisma.patient.count()) - 5).toBe(otherPatientCount);
    });
  });

  describe("running it again", () => {
    test("changes nothing", async () => {
      const before = await counts();
      const again = await seedPredictiveDemo();
      expect(again.patients.map((p) => p.created)).toEqual([false, false, false, false, false]);
      expect(again.patients.every((p) => Object.values(p.added).every((v) => v === false || v === 0))).toBe(true);
      expect(await counts()).toEqual(before);
    });

    test("a third run is also a no-op", async () => {
      const before = await counts();
      await seedPredictiveDemo();
      expect(await counts()).toEqual(before);
    });

    test("a run that stopped half way is completed, without duplicating what exists", async () => {
      const zainab = await patientByNote("declining kidney function");
      const before = await counts();
      const vitalsBefore = await prisma.vitals.count({ where: { patientId: zainab.id } });
      await prisma.vitals.deleteMany({ where: { patientId: zainab.id } });
      await prisma.prescriptionRecord.deleteMany({ where: { patientId: zainab.id } });

      await seedPredictiveDemo();
      const after = await counts();
      expect(await prisma.vitals.count({ where: { patientId: zainab.id } })).toBe(vitalsBefore);
      expect(after).toEqual(before);
    });
  });

  describe("what the seeded patients show", () => {
    test("declining kidney function: eGFR is falling towards 30", async () => {
      const patient = await patientByNote("declining kidney function");
      const res = await get(`/patients/${patient.id}/trajectories`);
      const egfr = res.body.measures.find((m) => m.key === "egfr");
      expect(egfr).toMatchObject({ status: "ok", trend: "falling", adverse: true });
      const g4 = egfr.thresholds.find((t) => t.value === 30);
      expect(g4.status).toBe("reaches");
      expect(g4.months).toBeLessThanOrEqual(24);
    });

    test("worsening HbA1c: the HbA1c trend is rising and above the poor-control line", async () => {
      const patient = await patientByNote("worsening HbA1c");
      const hba1c = (await get(`/patients/${patient.id}/trajectories`)).body.measures.find((m) => m.key === "hba1c");
      expect(hba1c).toMatchObject({ status: "ok", trend: "rising", adverse: true });
      expect(hba1c.series.at(-1).value).toBeGreaterThan(8);
    });

    test("stable control: no overdue care gap and no adverse trend", async () => {
      const patient = await patientByNote("stable control");
      const gaps = (await get(`/patients/${patient.id}/care-gaps`)).body.gaps;
      expect(gaps.filter((g) => g.status === "overdue")).toEqual([]);
      const measures = (await get(`/patients/${patient.id}/trajectories`)).body.measures;
      expect(measures.filter((m) => m.adverse)).toEqual([]);
    });

    test("overdue care gaps: HbA1c, urine albumin, lipids and uncontrolled blood pressure are overdue", async () => {
      const patient = await patientByNote("overdue care gaps");
      const overdue = (await get(`/patients/${patient.id}/care-gaps`)).body.gaps.filter((g) => g.status === "overdue").map((g) => g.ruleId);
      expect(overdue).toEqual(expect.arrayContaining(["hba1c-monitoring", "uacr-annual", "lipids-annual", "bp-uncontrolled"]));
    });

    test("medication panel: a falling clearance on metformin, a raised potassium on lisinopril, HbA1c above goal on a sulfonylurea and a not-checked drug", async () => {
      const zainab = (await get(`/patients/${(await patientByNote("declining kidney function")).id}/medication-risks`)).body;
      expect(zainab.flags.map((f) => f.signal)).toEqual(expect.arrayContaining(["renal_threshold_approaching", "potassium_high"]));

      const tariq = (await get(`/patients/${(await patientByNote("worsening HbA1c")).id}/medication-risks`)).body;
      expect(tariq.flags.map((f) => f.signal)).toContain("hba1c_above_goal");
      expect(tariq.notChecked.map((n) => n.drug)).toEqual(["Empagliflozin"]);

      const imtiaz = (await get(`/patients/${(await patientByNote("overdue care gaps")).id}/medication-risks`)).body;
      expect(imtiaz.flags.map((f) => f.signal)).toContain("bp_uncontrolled_on_treatment");
    });

    test("the performance panel honestly has nothing to show", async () => {
      const res = await get("/performance");
      const diabetes = res.body.conditions.find((c) => c.key === "diabetes");
      expect(diabetes.n).toBe(0);
      expect(diabetes.metrics.status).toBe("not_enough_data");
      expect(res.body.conditions.find((c) => c.key === "heart").supported).toBe(false);
    });

    test("no patient has an assessment, so the shadow-mode screens have no data", async () => {
      expect(await prisma.riskAssessment.count()).toBe(0);
    });
  });

  test("remove deletes only the five patients, and a later run puts them back", async () => {
    const before = await counts();
    const removed = await removePredictiveDemo();
    expect(removed.patients).toBe(5);
    expect((await counts()).patients).toBe(before.patients - 5);
    expect(await prisma.patient.count()).toBe(otherPatientCount);

    const again = await seedPredictiveDemo();
    expect(again.patients.every((p) => p.created)).toBe(true);
    expect((await counts()).patients).toBe(before.patients);
  });
});
