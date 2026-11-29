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
const DEMO_DOMAIN = "@demo.medpilot.local";

describeDb("demo data seed (integration)", () => {
  let prisma;
  let request;
  let seedDemo;
  let removeDemoData;

  const demoUsers = () => prisma.user.findMany({ where: { email: { endsWith: DEMO_DOMAIN } }, orderBy: { id: "asc" } });
  const demoPatients = () => prisma.patient.findMany({ where: { createdByReceptionist: { email: { endsWith: DEMO_DOMAIN } } } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    ({ seedDemo, removeDemoData } = require("../database/seedDemo"));
    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","FollowUp","LabResult","LabReport","Vitals","Visit","PrescriptionRecord","DiagnosisReport","RiskAssessment","Patient","Session","User","DoctorProfile","ReceptionistProfile","ReferenceRange" RESTART IDENTITY CASCADE',
    );
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("refuses to run in production unless explicitly allowed", async () => {
    const previous = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await expect(seedDemo({ password: PASSWORD })).rejects.toThrow(/production/i);
      expect(await demoUsers()).toHaveLength(0);
    } finally {
      process.env.NODE_ENV = previous;
    }
  });

  test("rejects a password that is too short", async () => {
    await expect(seedDemo({ password: "short" })).rejects.toThrow(/password/i);
  });

  describe("after seeding", () => {
    let summary;

    beforeAll(async () => {
      summary = await seedDemo({ password: PASSWORD });
    });

    test("creates one account per working role", async () => {
      const roles = (await demoUsers()).map((u) => u.role).sort();
      expect(roles).toEqual(["DOCTOR", "LAB_ADMIN", "NURSE", "RECEPTIONIST", "RESEARCHER", "STUDENT"]);
      expect(summary.users).toBe(6);
      expect(summary.accounts.map((a) => a.role).sort()).toEqual(roles);
    });

    test("every account can sign in with the password", async () => {
      for (const { email } of summary.accounts) {
        const res = await request.post("/api/auth/login").send({ email, password: PASSWORD });
        expect(res.status).toBe(200);
        expect(res.body.token).toBeTruthy();
      }
    });

    test("seeds enough real patients for the research export plus fictional demo patients", async () => {
      const patients = await demoPatients();
      const real = patients.filter((p) => !p.isDemo);
      const fictional = patients.filter((p) => p.isDemo);
      expect(real.length).toBeGreaterThanOrEqual(10);
      expect(fictional.length).toBeGreaterThanOrEqual(2);
      expect(summary.patients).toBe(patients.length);
    });

    test("most patients have a recorded height, so BMI needs no typing", async () => {
      const withHeight = (await demoPatients()).filter((p) => p.heightCm != null);
      expect(withHeight.length).toBeGreaterThanOrEqual(8);
    });

    test("patient text is stored encrypted, like real data", async () => {
      const [raw] = await prisma.$queryRawUnsafe('SELECT "fullName", "cnic" FROM "Patient" ORDER BY id LIMIT 1');
      expect(raw.fullName).toMatch(/^enc:|^v\d+:/);
      expect(raw.cnic).toMatch(/^enc:|^v\d+:/);
    });

    test("labs are flagged by the registry and cover normal, abnormal and critical results", async () => {
      const flags = new Set((await prisma.labResult.findMany({ select: { flag: true } })).map((r) => r.flag));
      expect(flags.has("NORMAL")).toBe(true);
      expect(flags.has("HIGH") || flags.has("LOW")).toBe(true);
      expect([...flags].some((f) => f.startsWith("CRITICAL"))).toBe(true);
    });

    test("critical results raised alerts, including one waiting for a doctor", async () => {
      const alerts = await prisma.alert.findMany({ where: { type: "CRITICAL_LAB" } });
      expect(alerts.length).toBeGreaterThanOrEqual(2);
      expect(alerts.some((a) => a.recipientId === null)).toBe(true);
      expect(alerts.some((a) => a.recipientId !== null)).toBe(true);
    });

    test("there is a full demo path: vitals, a visit, a diagnosis, a prescription and an overdue follow-up", async () => {
      expect(await prisma.vitals.count()).toBeGreaterThan(5);
      expect(await prisma.visit.count()).toBeGreaterThan(0);
      expect(await prisma.diagnosisReport.count()).toBeGreaterThan(0);
      const prescription = await prisma.prescriptionRecord.findFirst();
      expect(prescription.safetyReview).toBeTruthy();
      const overdue = await prisma.followUp.findMany({ where: { status: "OPEN", dueDate: { lt: new Date() } } });
      expect(overdue.length).toBeGreaterThan(0);
    });

    test("the student sees only the fictional patients", async () => {
      const login = await request.post("/api/auth/login").send({ email: `student${DEMO_DOMAIN}`, password: PASSWORD });
      const res = await request.get("/api/demo/patients").set({ Authorization: `Bearer ${login.body.token}` });
      expect(res.status).toBe(200);
      expect(res.body.patients.length).toBe((await demoPatients()).filter((p) => p.isDemo).length);
    });

    test("the demo nurse is linked to the demo doctor and sees exactly the demo doctor's patients", async () => {
      const login = await request.post("/api/auth/login").send({ email: `nurse${DEMO_DOMAIN}`, password: PASSWORD });
      expect(login.status).toBe(200);
      const res = await request.get("/api/patients/nurse").set({ Authorization: `Bearer ${login.body.token}` });
      expect(res.status).toBe(200);
      const doctor = await prisma.user.findFirst({ where: { email: `doctor${DEMO_DOMAIN}` } });
      const expected = await prisma.patient.count({ where: { assignedDoctorId: doctor.id } });
      expect(expected).toBeGreaterThan(0);
      expect(res.body.patients).toHaveLength(expected);
    });

    test("running it again changes nothing", async () => {
      const before = { users: await prisma.user.count(), patients: await prisma.patient.count(), labs: await prisma.labReport.count() };
      const again = await seedDemo({ password: PASSWORD });
      expect(again).toMatchObject({ skipped: true });
      expect({ users: await prisma.user.count(), patients: await prisma.patient.count(), labs: await prisma.labReport.count() }).toEqual(before);
    });

    test("reset removes the demo data and a fresh seed rebuilds the same shape", async () => {
      const before = { patients: summary.patients, users: summary.users };
      const removed = await removeDemoData();
      expect(removed).toMatchObject({ users: 6, patients: before.patients });
      expect(await demoUsers()).toHaveLength(0);
      expect(await prisma.patient.count()).toBe(0);
      expect(await prisma.labReport.count()).toBe(0);
      expect(await prisma.doctorProfile.count()).toBe(0);
      expect(await prisma.receptionistProfile.count()).toBe(0);

      const rebuilt = await seedDemo({ password: PASSWORD });
      expect(rebuilt).toMatchObject({ users: before.users, patients: before.patients });
    });

    test("data that is not demo data survives a reset", async () => {
      const keeper = await prisma.user.create({ data: { fullName: "Real Doctor", email: "real@hospital.org", password: "x", phoneNumber: "0300", hospital: "H", role: "DOCTOR" } });
      await removeDemoData();
      expect(await prisma.user.findUnique({ where: { id: keeper.id } })).not.toBeNull();
    });
  });
});
