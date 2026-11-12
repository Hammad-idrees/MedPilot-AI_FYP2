// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
const TEST_DB = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB ? describe : describe.skip;

// The suite truncates tables, so refuse anything that is not clearly a test database.
if (TEST_DB && !/test/i.test(new URL(TEST_DB).pathname)) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'");
}

if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
  process.env.CLIENT_URL = "http://localhost:5173";
}

const { tokenFor } = require("./helpers/session");

describeDb("clinical data + duplicate detection (integration)", () => {
  let request;
  let prisma;
  let seedReferenceRanges;
  const tokens = {};
  const ids = {};

  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const makeUser = (data) =>
    prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    ({ seedReferenceRanges } = require("../database/seedReferenceRanges"));

    await prisma.$executeRawUnsafe(
      'TRUNCATE "LabResult","LabReport","Vitals","Visit","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    await seedReferenceRanges();

    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const otherDoctor = await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    const admin = await makeUser({ fullName: "Adm", email: "s@t.io", role: "SYSTEM_ADMIN" });
    Object.assign(ids, { doctor: doctor.id, otherDoctor: otherDoctor.id, reception: reception.id });
    for (const [key, user] of [
      ["doctor", doctor],
      ["otherDoctor", otherDoctor],
      ["reception", reception],
      ["admin", admin],
    ]) {
      tokens[key] = await tokenFor(prisma, user.id);
    }

    const patient = await prisma.patient.create({
      data: {
        fullName: "Muhammad Ali Khan",
        dateOfBirth: new Date("1985-05-01"),
        gender: "MALE",
        phoneNumber: "0300-1234567",
        cnic: "35202-1111111-1",
        bloodGroup: "O+",
        createdByReceptionistId: reception.id,
        assignedDoctorId: doctor.id,
      },
    });
    ids.patient = patient.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("lab reports", () => {
    test("flags results server-side from the reference table", async () => {
      const res = await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({
          patientId: ids.patient,
          reportDate: "2026-09-01",
          results: [
            { testCode: "hb", value: 15 },
            { testCode: "GLU_F", value: 131 },
            { testCode: "K", value: 7.2 },
            { testCode: "CUSTOM_X", value: 5, testName: "Custom", unit: "u", refHigh: 4 },
          ],
        });

      expect(res.status).toBe(201);
      const flags = Object.fromEntries(res.body.report.results.map((r) => [r.testCode, r.flag]));
      expect(flags).toEqual({ HB: "NORMAL", GLU_F: "HIGH", K: "CRITICAL_HIGH", CUSTOM_X: "HIGH" });
      expect(res.body.report.summary).toEqual({ abnormalCount: 3, criticalCount: 1, noReferenceCount: 0 });
      expect(res.body.report.source).toBe("MANUAL");
    });

    test("ignores a client-supplied flag", async () => {
      const res = await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, results: [{ testCode: "HB", value: 5, flag: "NORMAL" }] });
      expect(res.body.report.results[0].flag).toBe("CRITICAL_LOW");
    });

    test("an unknown test with no range is NO_REFERENCE", async () => {
      const res = await request
        .post("/api/clinical-data/labs")
        .set(auth("reception"))
        .send({ patientId: ids.patient, results: [{ testCode: "MYSTERY", value: 1 }] });
      expect(res.status).toBe(201);
      expect(res.body.report.results[0].flag).toBe("NO_REFERENCE");
    });

    test("rejects a wrong unit for a registered test instead of mis-flagging it", async () => {
      const res = await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, results: [{ testCode: "GLU_F", value: 5.5, unit: "mmol/L" }] });
      expect(res.status).toBe(400);
      expect(res.body.message).toMatch(/mg\/dL/);

      const ok = await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, reportDate: "2026-09-05", results: [{ testCode: "NA", value: 140, unit: "MMOL/L" }] });
      expect(ok.status).toBe(201);
    });

    test("a registered test for a child keeps its registry unit and is NO_REFERENCE", async () => {
      const child = await prisma.patient.create({
        data: {
          fullName: "Young Patient",
          dateOfBirth: new Date("2018-01-01"),
          gender: "FEMALE",
          phoneNumber: "0301-0000001",
          cnic: "35202-5555555-5",
          bloodGroup: "B+",
          createdByReceptionistId: ids.reception,
          assignedDoctorId: ids.doctor,
        },
      });
      const res = await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: child.id, results: [{ testCode: "HB", value: 11 }] });
      expect(res.body.report.results[0]).toMatchObject({ flag: "NO_REFERENCE", unit: "g/dL", testName: "Haemoglobin" });
    });

    test("rejects malformed values and non-string test codes", async () => {
      const send = (results) =>
        request.post("/api/clinical-data/labs").set(auth("doctor")).send({ patientId: ids.patient, results });
      const statuses = (await Promise.all([send([{ testCode: { a: 1 }, value: 1 }]), send([{ testCode: "HB", value: [1, 2] }])])).map(
        (r) => r.status,
      );
      expect(statuses).toEqual([400, 400]);
    });

    test("rejects an empty or malformed report", async () => {
      const empty = await request.post("/api/clinical-data/labs").set(auth("doctor")).send({ patientId: ids.patient, results: [] });
      const bad = await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, results: [{ testCode: "HB", value: "abc" }] });
      expect([empty.status, bad.status]).toEqual([400, 400]);
    });

    test("returns a chronological trend with flags", async () => {
      await request
        .post("/api/clinical-data/labs")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, reportDate: "2026-08-01", results: [{ testCode: "GLU_F", value: 95 }] });

      const res = await request
        .get(`/api/clinical-data/patient/${ids.patient}/labs/trend?testCode=glu_f`)
        .set(auth("doctor"));
      expect(res.status).toBe(200);
      expect(res.body.points.map((p) => p.value)).toEqual([95, 131]);
      expect(res.body.points.map((p) => p.flag)).toEqual(["NORMAL", "HIGH"]);
    });
  });

  describe("access control", () => {
    test("a doctor cannot read or write another doctor's patient", async () => {
      const read = await request.get(`/api/clinical-data/patient/${ids.patient}/labs`).set(auth("otherDoctor"));
      const write = await request
        .post("/api/clinical-data/vitals")
        .set(auth("otherDoctor"))
        .send({ patientId: ids.patient, heartRate: 70 });
      expect([read.status, write.status]).toEqual([403, 403]);
    });

    test("system admins and anonymous callers are rejected", async () => {
      const admin = await request.get(`/api/clinical-data/patient/${ids.patient}/overview`).set(auth("admin"));
      const anon = await request.get(`/api/clinical-data/patient/${ids.patient}/overview`);
      expect([admin.status, anon.status]).toEqual([403, 401]);
    });

    test("only doctors can record visits", async () => {
      const res = await request
        .post("/api/clinical-data/visits")
        .set(auth("reception"))
        .send({ patientId: ids.patient, summary: "x" });
      expect(res.status).toBe(403);
    });

    test("unknown patients give 404", async () => {
      const res = await request.get("/api/clinical-data/patient/99999/labs").set(auth("doctor"));
      expect(res.status).toBe(404);
    });

    test("receptionists can enter data but not read clinical records", async () => {
      const paths = ["overview", "vitals", "labs", "visits", "labs/trend?testCode=HB"];
      const reads = await Promise.all(
        paths.map((p) => request.get(`/api/clinical-data/patient/${ids.patient}/${p}`).set(auth("reception"))),
      );
      expect(reads.map((r) => r.status)).toEqual([403, 403, 403, 403, 403]);
    });
  });

  describe("vitals and visits", () => {
    test("records vitals and lists them newest first", async () => {
      await request.post("/api/clinical-data/vitals").set(auth("doctor")).send({ patientId: ids.patient, systolicBp: 120, diastolicBp: 80, recordedAt: "2026-09-01T08:00:00Z" });
      await request.post("/api/clinical-data/vitals").set(auth("reception")).send({ patientId: ids.patient, heartRate: 88, recordedAt: "2026-09-02T08:00:00Z" });

      const res = await request.get(`/api/clinical-data/patient/${ids.patient}/vitals`).set(auth("doctor"));
      expect(res.body.vitals.map((v) => v.heartRate)).toEqual([88, null]);
    });

    test("rejects fractional whole-number vitals and array values with 400, not 500", async () => {
      const send = (body) =>
        request.post("/api/clinical-data/vitals").set(auth("doctor")).send({ patientId: ids.patient, ...body });
      const statuses = (await Promise.all([send({ spo2: 97.5 }), send({ heartRate: [70, 80] }), send({ temperatureC: 36.6 })])).map(
        (r) => r.status,
      );
      expect(statuses).toEqual([400, 400, 201]);
    });

    test("rejects patient ids beyond the integer column", async () => {
      const res = await request.get("/api/clinical-data/patient/1e20/labs").set(auth("doctor"));
      expect(res.status).toBe(400);
    });

    test("rejects vitals with no measurement and out-of-range values", async () => {
      const none = await request.post("/api/clinical-data/vitals").set(auth("doctor")).send({ patientId: ids.patient });
      const crazy = await request.post("/api/clinical-data/vitals").set(auth("doctor")).send({ patientId: ids.patient, heartRate: 900 });
      expect([none.status, crazy.status]).toEqual([400, 400]);
    });

    test("records a visit and exposes everything through the overview", async () => {
      const visit = await request
        .post("/api/clinical-data/visits")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, summary: "Follow-up for diabetes", plan: "Repeat HbA1c in 3 months" });
      expect(visit.status).toBe(201);

      const res = await request.get(`/api/clinical-data/patient/${ids.patient}/overview`).set(auth("doctor"));
      expect(res.body.visits[0].summary).toBe("Follow-up for diabetes");
      expect(res.body.vitals.length).toBeGreaterThanOrEqual(2);
      expect(res.body.labReports.length).toBeGreaterThanOrEqual(3);
      expect(res.body.abnormalResults.map((r) => r.testCode)).toEqual(expect.arrayContaining(["GLU_F", "K", "HB"]));
    });
  });

  describe("reference ranges", () => {
    test("lists the seeded ranges", async () => {
      const res = await request.get("/api/clinical-data/reference-ranges").set(auth("doctor"));
      expect(res.status).toBe(200);
      expect(res.body.ranges.length).toBeGreaterThan(30);
    });
  });

  describe("duplicate patient detection", () => {
    const newPatient = (overrides) => ({
      fullName: "Muhammad Ali Khan",
      dateOfBirth: "1985-05-01",
      gender: "MALE",
      phoneNumber: "0333-0000000",
      cnic: "35202-2222222-2",
      bloodGroup: "A+",
      ...overrides,
    });

    test("warns with 409 and the matching record", async () => {
      const res = await request.post("/api/patients").set(auth("reception")).send(newPatient());
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("POSSIBLE_DUPLICATE");
      expect(res.body.duplicates[0]).toEqual({
        id: ids.patient,
        fullName: "Muhammad Ali Khan",
        cnic: "*****-*******-1",
        reason: "Same name and date of birth",
      });
    });

    test("matches a phone number written in a different format", async () => {
      const res = await request
        .post("/api/patients")
        .set(auth("reception"))
        .send(newPatient({ fullName: "Mohamed Ali Khan", dateOfBirth: "1970-01-01", phoneNumber: "03001234567", cnic: "35202-4444444-4" }));
      expect(res.status).toBe(409);
      expect(res.body.duplicates[0]).toMatchObject({ id: ids.patient, reason: "Same phone number and similar name" });
    });

    test("an impossible date of birth is a 400, not a server error", async () => {
      const res = await request.post("/api/patients").set(auth("reception")).send(newPatient({ dateOfBirth: "2026-02-31", cnic: "35202-6666666-6" }));
      expect(res.status).toBe(400);
    });

    test("creates the patient once the receptionist confirms", async () => {
      const res = await request
        .post("/api/patients")
        .set(auth("reception"))
        .send(newPatient({ confirmDuplicate: true }));
      expect(res.status).toBe(201);
    });

    test("a different person sharing only a birthday is not flagged", async () => {
      const res = await request
        .post("/api/patients")
        .set(auth("reception"))
        .send(newPatient({ fullName: "Sara Noor", cnic: "35202-3333333-3", phoneNumber: "0344-1111111" }));
      expect(res.status).toBe(201);
    });

    test("the same CNIC is still a hard conflict", async () => {
      const res = await request
        .post("/api/patients")
        .set(auth("reception"))
        .send(newPatient({ cnic: "35202-1111111-1", confirmDuplicate: true }));
      expect(res.status).toBe(409);
      expect(res.body.code).toBeUndefined();
    });
  });
});
