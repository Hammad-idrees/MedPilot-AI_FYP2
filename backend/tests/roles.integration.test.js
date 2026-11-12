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
  process.env.RESEARCH_MIN_COHORT = "3";
}

const { tokenFor } = require("./helpers/session");

describeDb("new roles: lab admin, researcher, student (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const bearer = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  // audit rows are written after the response is sent, so poll briefly
  const waitForAudit = async (where, { count = 1 } = {}) => {
    for (let i = 0; i < 50; i += 1) {
      const rows = await prisma.auditLog.findMany({ where, orderBy: { id: "asc" } });
      if (rows.length >= count) return rows;
      await new Promise((r) => setTimeout(r, 40));
    }
    return prisma.auditLog.findMany({ where, orderBy: { id: "asc" } });
  };

  const makePatient = (data) =>
    prisma.patient.create({
      data: {
        dateOfBirth: new Date("1980-06-15"),
        gender: "FEMALE",
        bloodGroup: "B+",
        createdByReceptionistId: ids.reception,
        phoneNumber: "0300-0000000",
        ...data,
      },
    });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","Session","Vitals","LabResult","LabReport","Visit","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const users = {
      doctor: await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" }),
      reception: await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" }),
      admin: await mk({ fullName: "Adm", email: "s@t.io", role: "SYSTEM_ADMIN" }),
      labAdmin: await mk({ fullName: "Lab", email: "l@t.io", role: "LAB_ADMIN" }),
      researcher: await mk({ fullName: "Res", email: "x@t.io", role: "RESEARCHER" }),
      student: await mk({ fullName: "Stu", email: "u@t.io", role: "STUDENT" }),
    };
    ids.reception = users.reception.id;
    for (const [key, user] of Object.entries(users)) tokens[key] = await tokenFor(prisma, user.id);

    ids.demo = (await makePatient({ fullName: "Demo Dina", cnic: "11111-1111111-1", isDemo: true })).id;
    ids.real1 = (await makePatient({ fullName: "Real Person One", cnic: "22222-2222222-2", phoneNumber: "0301-1111111", allergies: "penicillin" })).id;
    ids.real2 = (await makePatient({ fullName: "Real Person Two", cnic: "33333-3333333-3", gender: "MALE" })).id;
    ids.real3 = (await makePatient({ fullName: "Real Person Three", cnic: "44444-4444444-4" })).id;
    await prisma.vitals.create({ data: { patientId: ids.demo, recordedById: users.doctor.id, systolicBp: 118, notes: "demo note" } });
    await prisma.vitals.create({ data: { patientId: ids.real1, recordedById: users.doctor.id, systolicBp: 150, notes: "lives at 12 Canal Road" } });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("audit log viewer", () => {
    test("lab admins and system admins can read it; others cannot", async () => {
      await request.get(`/api/patients/${ids.real1}`).set(bearer("reception"));
      const labAdmin = await request.get("/api/admin/audit-logs").set(bearer("labAdmin"));
      const admin = await request.get("/api/admin/audit-logs").set(bearer("admin"));
      expect([labAdmin.status, admin.status]).toEqual([200, 200]);

      const denied = await Promise.all(
        ["doctor", "reception", "researcher", "student"].map((who) => request.get("/api/admin/audit-logs").set(bearer(who))),
      );
      expect(denied.map((r) => r.status)).toEqual([403, 403, 403, 403]);
      expect((await request.get("/api/admin/audit-logs")).status).toBe(401);
    });

    test("filters by patient and action, paginates, and names the user", async () => {
      await waitForAudit({ patientId: ids.real1, action: "READ" });
      const res = await request.get(`/api/admin/audit-logs?patientId=${ids.real1}&action=READ&limit=5`).set(bearer("labAdmin"));
      expect(res.status).toBe(200);
      expect(res.body.logs.length).toBeGreaterThanOrEqual(1);
      expect(res.body.logs.every((l) => l.patientId === ids.real1 && l.action === "READ")).toBe(true);
      expect(res.body.logs[0].userName).toBe("Rec");
      expect(res.body.limit).toBe(5);
    });

    test("rejects malformed filters", async () => {
      for (const q of ["action=DROP", "userId=abc", "limit=9999", "from=yesterday", "page=0"]) {
        expect((await request.get(`/api/admin/audit-logs?${q}`).set(bearer("labAdmin"))).status).toBe(400);
      }
    });

    test("reading the audit log is itself audited", async () => {
      const before = await prisma.auditLog.count({ where: { route: "/api/admin/audit-logs", action: "READ" } });
      await request.get("/api/admin/audit-logs").set(bearer("labAdmin"));
      const rows = await waitForAudit({ route: "/api/admin/audit-logs", action: "READ" }, { count: before + 1 });
      expect(rows.length).toBe(before + 1);
    });
  });

  describe("lab admin", () => {
    test("can read reference ranges but not patient data", async () => {
      expect((await request.get("/api/clinical-data/reference-ranges").set(bearer("labAdmin"))).status).toBe(200);
      expect((await request.get(`/api/patients/${ids.real1}`).set(bearer("labAdmin"))).status).toBe(403);
      expect((await request.get(`/api/clinical-data/patient/${ids.real1}/overview`).set(bearer("labAdmin"))).status).toBe(403);
    });
  });

  describe("researcher export", () => {
    test("returns a de-identified dataset without demo patients", async () => {
      const res = await request.get("/api/research/dataset").set(bearer("researcher"));
      expect(res.status).toBe(200);
      expect(res.body.patientCount).toBe(3);
      const text = JSON.stringify(res.body);
      for (const leaked of ["Real Person", "Demo Dina", "22222", "0301", "penicillin", "Canal Road", "demo note", "@t.io"]) {
        expect(text).not.toContain(leaked);
      }
      const first = res.body.subjects[0];
      expect(first.subjectId).toMatch(/^[0-9a-f]{16}$/);
      expect(first.ageBand).toMatch(/^\d+-\d+$/);
      expect(first.vitals[0]).toMatchObject({ systolicBp: 150 });
      expect(first.vitals[0].month).toMatch(/^\d{4}-\d{2}$/);
    });

    test("pseudonyms are stable between exports", async () => {
      const a = await request.get("/api/research/dataset").set(bearer("researcher"));
      const b = await request.get("/api/research/dataset").set(bearer("researcher"));
      expect(a.body.subjects.map((s) => s.subjectId)).toEqual(b.body.subjects.map((s) => s.subjectId));
    });

    test("refuses when the cohort is too small to protect privacy", async () => {
      process.env.RESEARCH_MIN_COHORT = "50";
      const res = await request.get("/api/research/dataset").set(bearer("researcher"));
      process.env.RESEARCH_MIN_COHORT = "3";
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/at least 50 patients/);
    });

    test("is for researchers only", async () => {
      for (const who of ["doctor", "reception", "admin", "labAdmin", "student"]) {
        expect((await request.get("/api/research/dataset").set(bearer(who))).status).toBe(403);
      }
      expect((await request.get("/api/research/dataset")).status).toBe(401);
    });
  });

  describe("student demo access", () => {
    test("lists only demo patients", async () => {
      const res = await request.get("/api/demo/patients").set(bearer("student"));
      expect(res.status).toBe(200);
      expect(res.body.patients.map((p) => p.id)).toEqual([ids.demo]);
      expect(res.body.patients[0].dateOfBirth).toBeUndefined();
      expect(res.body.patients[0].age).toEqual(expect.any(Number));
    });

    test("can read a demo patient's overview", async () => {
      const res = await request.get(`/api/demo/patients/${ids.demo}/overview`).set(bearer("student"));
      expect(res.status).toBe(200);
      expect(res.body.vitals[0].systolicBp).toBe(118);
    });

    test("cannot read real patients, through either route", async () => {
      expect((await request.get(`/api/demo/patients/${ids.real1}/overview`).set(bearer("student"))).status).toBe(403);
      expect((await request.get(`/api/clinical-data/patient/${ids.real1}/overview`).set(bearer("student"))).status).toBe(403);
      expect((await request.get(`/api/patients/${ids.real1}`).set(bearer("student"))).status).toBe(403);
    });

    test("a denial from a router-level guard is audited", async () => {
      await request.get(`/api/patient-records/patient/${ids.real1}`).set(bearer("student"));
      const rows = await waitForAudit({ action: "DENIED", route: "/api/patient-records/patient/:id" });
      expect(rows.length).toBeGreaterThanOrEqual(1);
      expect(rows[0].userRole).toBe("STUDENT");
    });

    test("cannot write anything", async () => {
      const writes = await Promise.all([
        request.post("/api/clinical-data/vitals").set(bearer("student")).send({ patientId: ids.demo, systolicBp: 120 }),
        request.post("/api/clinical-data/visits").set(bearer("student")).send({ patientId: ids.demo, summary: "x" }),
        request.post("/api/patients").set(bearer("student")).send({}),
      ]);
      expect(writes.map((r) => r.status)).toEqual([403, 403, 403]);
    });

    test("the service layer also refuses student writes", async () => {
      const service = require("../services/clinicalDataService");
      const student = { id: 1, role: "STUDENT" };
      await expect(service.recordVitals(student, { patientId: ids.demo, systolicBp: 120 })).rejects.toThrow(/Access denied/);
    });

    test("demo routes are students-only", async () => {
      expect((await request.get("/api/demo/patients").set(bearer("doctor"))).status).toBe(403);
      expect((await request.get("/api/demo/patients")).status).toBe(401);
    });
  });

  describe("creating the new roles", () => {
    const body = (over = {}) => ({
      fullName: "New Person",
      email: "new@t.io",
      password: "long-enough-pw",
      phoneNumber: "0300",
      hospital: "H",
      role: "STUDENT",
      ...over,
    });

    test("only a system admin can create them", async () => {
      expect((await request.post("/api/auth/admin/create-staff").set(bearer("doctor")).send(body())).status).toBe(403);
      expect((await request.post("/api/auth/admin/create-staff").send(body())).status).toBe(401);
    });

    test("creates the account and the new user can sign in", async () => {
      const res = await request.post("/api/auth/admin/create-staff").set(bearer("admin")).send(body());
      expect(res.status).toBe(201);
      expect(res.body.user).toMatchObject({ email: "new@t.io", role: "STUDENT" });
      expect(res.body.user.password).toBeUndefined();
      const login = await request.post("/api/auth/login").send({ email: "new@t.io", password: "long-enough-pw" });
      expect(login.status).toBe(200);
      expect(login.body.user.role).toBe("STUDENT");
    });

    test("rejects clinical and admin roles, and duplicate emails", async () => {
      for (const role of ["SYSTEM_ADMIN", "DOCTOR", "nonsense"]) {
        expect((await request.post("/api/auth/admin/create-staff").set(bearer("admin")).send(body({ role, email: `${role}@t.io` }))).status).toBe(400);
      }
      expect((await request.post("/api/auth/admin/create-staff").set(bearer("admin")).send(body())).status).toBe(409);
    });
  });
});
