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

const binaryParser = (res, callback) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

const { tokenFor } = require("./helpers/session");

describeDb("medication safety (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const check = (body, who = "doctor") =>
    request.post("/api/medication-safety/check").set(auth(who)).send({ patientId: ids.patient, ...body });
  const save = (body, who = "doctor") =>
    request.post("/api/patient-records/prescription").set(auth(who)).send({ patientId: ids.patient, ...body });

  const makeUser = (data) =>
    prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "City Hospital", ...data } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");

    await prisma.$executeRawUnsafe(
      'TRUNCATE "PrescriptionRecord","LabResult","LabReport","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );

    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const otherDoctor = await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    for (const [key, user] of [["doctor", doctor], ["otherDoctor", otherDoctor], ["reception", reception]]) {
      tokens[key] = await tokenFor(prisma, user.id);
    }

    const patient = await prisma.patient.create({
      data: {
        fullName: "Muhammad Ali Khan",
        dateOfBirth: new Date("1955-01-01"),
        gender: "MALE",
        phoneNumber: "0300-1234567",
        cnic: "35202-1111111-1",
        bloodGroup: "O+",
        weight: 70,
        allergies: "Penicillin",
        chronicDiseases: "Type 2 diabetes",
        currentMedications: "Warfarin, Amlodipine",
        createdByReceptionistId: reception.id,
        assignedDoctorId: doctor.id,
      },
    });
    ids.patient = patient.id;

    // Creatinine 2.5 mg/dL at age 70+ and 70 kg gives a clearance of roughly 26 mL/min.
    await prisma.labReport.create({
      data: {
        patientId: patient.id,
        enteredById: doctor.id,
        reportDate: new Date(Date.now() - 10 * 24 * 60 * 60 * 1000),
        results: { create: [{ testCode: "CREAT", testName: "Creatinine", value: 2.5, unit: "mg/dL", flag: "HIGH" }] },
      },
    });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("POST /api/medication-safety/check", () => {
    const risky = [
      { drugName: "Aspirin", dose: "75 mg", frequency: "Once daily" },
      { drugName: "Amoxicillin", dose: "500 mg", frequency: "Three times daily" },
      { drugName: "Metformin", dose: "500 mg", frequency: "Twice daily" },
    ];

    test("combines interaction, allergy and renal findings using the patient's stored record", async () => {
      const res = await check({ prescription: risky });
      expect(res.status).toBe(200);

      const flagIds = res.body.result.flags.map((f) => f.id);
      expect(flagIds).toEqual(expect.arrayContaining(["interaction:warfarin+aspirin", "allergy:penicillin:amoxicillin"]));
      expect(flagIds.some((id) => id.startsWith("renal:metformin:avoid@2:"))).toBe(true);
      expect(res.body.result.renal).toMatchObject({ source: "lab", stale: false });
      expect(res.body.result.renal.crcl).toBeGreaterThan(20);
      expect(res.body.result.renal.crcl).toBeLessThan(30);
      expect(res.body.result.summary.critical).toBeGreaterThanOrEqual(3);
    });

    test("a manual GFR overrides the lab-derived one", async () => {
      const res = await check({ prescription: risky, gfr: 90 });
      expect(res.body.result.renal).toMatchObject({ source: "manual", crcl: 90 });
      expect(res.body.result.flags.some((f) => f.id.startsWith("renal:metformin:avoid"))).toBe(false);
    });

    test("the client cannot hide the patient's existing medications", async () => {
      const res = await check({ prescription: [{ drugName: "Aspirin", dose: "75 mg" }], existingMeds: [] });
      expect(res.body.result.interactions.map((f) => f.id)).toContain("interaction:warfarin+aspirin");
    });

    test("repeating a drug the patient already takes is flagged", async () => {
      const res = await check({ prescription: [{ drugName: "Amlodipine", dose: "5 mg" }] });
      expect(res.body.result.duplicates[0].message).toMatch(/already in the patient's current medications/);
    });

    test("pregnancy supplied with the request triggers pregnancy contraindications", async () => {
      const drugs = [{ drugName: "Warfarin", dose: "5 mg", frequency: "Once daily" }];
      const yes = await check({ prescription: drugs, isPregnant: true });
      const no = await check({ prescription: drugs, isPregnant: false });
      expect(yes.body.result.contraindications).toHaveLength(1);
      expect(no.body.result.contraindications).toHaveLength(0);
    });

    test("a manual GFR far above the lab value is itself a critical flag", async () => {
      const res = await check({ prescription: [{ drugName: "Metformin", dose: "500 mg", frequency: "Twice daily" }], gfr: 250 });
      const flag = res.body.result.flags.find((f) => f.id.startsWith("renal:manual-gfr"));
      expect(flag.severity).toBe("critical");
      expect(res.body.result.renal.labCrcl).toBeLessThan(30);
    });

    test("a clean prescription is safe", async () => {
      const res = await check({ prescription: [{ drugName: "Atorvastatin", dose: "20 mg", frequency: "Once daily" }] });
      expect(res.body.result.summary.safe).toBe(true);
    });

    test("rejects a non-boolean pregnancy flag", async () => {
      expect((await check({ prescription: [{ drugName: "Aspirin" }], isPregnant: "yes" })).status).toBe(400);
    });

    test("rejects malformed input with 400", async () => {
      const statuses = (
        await Promise.all([
          check({ prescription: [] }),
          check({ prescription: [{ drugName: { a: 1 } }] }),
          check({ prescription: [{ drugName: "Aspirin" }], gfr: [1, 2] }),
          check({ prescription: [{ drugName: "Aspirin" }], hepaticStatus: "Excellent" }),
        ])
      ).map((r) => r.status);
      expect(statuses).toEqual([400, 400, 400, 400]);
    });

    test("enforces authentication, role and patient assignment", async () => {
      const body = { prescription: [{ drugName: "Aspirin" }] };
      const anon = await request.post("/api/medication-safety/check").send({ patientId: ids.patient, ...body });
      const nurse = await check(body, "reception");
      const stranger = await check(body, "otherDoctor");
      const missing = await request.post("/api/medication-safety/check").set(auth("doctor")).send({ patientId: 99999, ...body });
      expect([anon.status, nurse.status, stranger.status, missing.status]).toEqual([401, 403, 403, 404]);
    });
  });

  describe("saving a prescription is gated on the server", () => {
    const drugs = [
      { drugName: "Aspirin", dose: "75 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing" },
    ];

    test("unacknowledged critical flags block the save and nothing is stored", async () => {
      const res = await save({ drugs });
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("UNACKNOWLEDGED_CRITICAL");
      expect(res.body.flags.map((f) => f.id)).toContain("interaction:warfarin+aspirin");
      expect(await prisma.prescriptionRecord.count()).toBe(0);
    });

    test("a token reason does not count as an acknowledgement", async () => {
      const res = await save({ drugs, overrides: { "interaction:warfarin+aspirin": "ok" } });
      expect(res.status).toBe(409);
    });

    test("acknowledging every critical flag saves the prescription with its review", async () => {
      const blocked = await save({ drugs });
      const overrides = Object.fromEntries(blocked.body.flags.map((f) => [f.id, "Benefit outweighs risk; INR monitored weekly"]));

      const res = await save({ drugs, overrides });
      expect(res.status).toBe(201);

      const review = JSON.parse(res.body.record.safetyReview);
      expect(review.summary.critical).toBeGreaterThanOrEqual(1);
      expect(review.flags.find((f) => f.id === "interaction:warfarin+aspirin").overrideReason).toMatch(/INR monitored/);
      ids.savedPrescription = res.body.record.id;
    });

    test("a clean prescription saves without any override", async () => {
      const res = await save({ drugs: [{ drugName: "Atorvastatin", dose: "20 mg", frequency: "Once daily" }] });
      expect(res.status).toBe(201);
      expect(JSON.parse(res.body.record.safetyReview).summary.safe).toBe(true);
    });

    test("forcing a high GFR to hide the renal limit still needs an acknowledgement", async () => {
      const res = await save({ drugs: [{ drugName: "Metformin", dose: "500 mg", frequency: "Twice daily" }], gfr: 250 });
      expect(res.status).toBe(409);
      expect(res.body.flags.some((f) => f.id.startsWith("renal:manual-gfr"))).toBe(true);
    });

    test("the gate also covers renal limits derived from labs", async () => {
      const res = await save({ drugs: [{ drugName: "Metformin", dose: "500 mg", frequency: "Twice daily" }] });
      expect(res.status).toBe(409);
      expect(res.body.flags.some((f) => f.id.startsWith("renal:metformin:avoid"))).toBe(true);
    });

    test("a forged GFR or hepatic status cannot be used to dodge renal flags", async () => {
      const drugs = [{ drugName: "Metformin", dose: "500 mg", frequency: "Twice daily" }];
      const statuses = (
        await Promise.all([save({ drugs, gfr: 9999 }), save({ drugs, gfr: [90] }), save({ drugs, hepaticStatus: "fine" })])
      ).map((r) => r.status);
      expect(statuses).toEqual([400, 400, 400]);
      // drugs is stored encrypted, so it cannot be filtered in SQL
      const saved = await prisma.prescriptionRecord.findMany({ select: { drugs: true } });
      expect(saved.filter((r) => r.drugs.includes("Metformin"))).toHaveLength(0);
    });

    test("rejects malformed or oversized save payloads with 400", async () => {
      const ok = { drugName: "Paracetamol", dose: "500 mg" };
      const cases = [
        { drugs: Array.from({ length: 31 }, () => ok) },
        { drugs: [{ drugName: { a: 1 } }] },
        { drugs: [{ ...ok, dose: "9".repeat(5000) }] },
        { drugs: [{ ...ok, notes: "n".repeat(600) }] },
        { drugs: [ok], overrides: ["not", "an", "object"] },
        { drugs: [ok], overrides: { "a": "x".repeat(501) } },
        { drugs: [ok], overrides: { "a": { nested: true } } },
        { drugs: [ok], notes: "n".repeat(1001) },
      ];
      const statuses = (await Promise.all(cases.map((c) => save(c)))).map((r) => r.status);
      expect(statuses).toEqual(cases.map(() => 400));
    });

    test("a patient id that is not an integer is a 400, not a server error", async () => {
      const res = await request.post("/api/patient-records/prescription").set(auth("doctor")).send({ patientId: "1abc", drugs: [{ drugName: "Paracetamol" }] });
      expect(res.status).toBe(400);
    });

    test("a drug without a name is a 400", async () => {
      const res = await save({ drugs: [{ dose: "5 mg" }] });
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/medication-safety/prescriptions/:id/pdf", () => {
    const pdf = (id, who = "doctor") =>
      request.get(`/api/medication-safety/prescriptions/${id}/pdf`).set(auth(who)).buffer(true).parse(binaryParser);

    test("returns a PDF to the prescribing doctor", async () => {
      const res = await pdf(ids.savedPrescription);
      expect(res.status).toBe(200);
      expect(res.headers["content-type"]).toMatch(/application\/pdf/);
      expect(res.headers["content-disposition"]).toContain(`prescription-${ids.savedPrescription}.pdf`);
      expect(res.body.subarray(0, 5).toString()).toBe("%PDF-");
      expect(res.body.length).toBeGreaterThan(1500);
    });

    test("still renders when names contain characters outside Latin-1", async () => {
      const patient = await prisma.patient.create({
        data: {
          fullName: "عائشہ Bibi",
          dateOfBirth: new Date("1990-01-01"),
          gender: "FEMALE",
          phoneNumber: "0301-0000009",
          cnic: "35202-9999999-9",
          bloodGroup: "A+",
          createdByReceptionistId: ids.reception,
          assignedDoctorId: ids.doctor,
        },
      });
      const record = await prisma.prescriptionRecord.create({
        data: { patientId: patient.id, doctorId: ids.doctor, drugs: JSON.stringify([{ drugName: "Paracetamol", dose: "500 mg" }]) },
      });
      const res = await pdf(record.id);
      expect(res.status).toBe(200);
      expect(res.body.subarray(0, 5).toString()).toBe("%PDF-");
    });

    test("legacy rows with an oversized dose or malformed review still print", async () => {
      const record = await prisma.prescriptionRecord.create({
        data: {
          patientId: ids.patient,
          doctorId: ids.doctor,
          drugs: JSON.stringify([{ drugName: "Paracetamol", dose: "9".repeat(8000), frequency: "f".repeat(8000) }, "not-an-object", null]),
          safetyReview: JSON.stringify({ summary: "wrong", flags: "nope" }),
        },
      });
      const started = Date.now();
      const res = await pdf(record.id);
      expect(res.status).toBe(200);
      expect(res.body.subarray(0, 5).toString()).toBe("%PDF-");
      expect(Date.now() - started).toBeLessThan(5000);
    });

    test("a stored review that is not JSON does not break printing", async () => {
      const record = await prisma.prescriptionRecord.create({
        data: { patientId: ids.patient, doctorId: ids.doctor, drugs: "{not json", safetyReview: "<<<garbage" },
      });
      expect((await pdf(record.id)).status).toBe(200);
    });

    test("other doctors, receptionists and unknown ids are refused", async () => {
      const other = await pdf(ids.savedPrescription, "otherDoctor");
      const nurse = await pdf(ids.savedPrescription, "reception");
      const missing = await pdf(99999);
      expect([other.status, nurse.status, missing.status]).toEqual([403, 403, 404]);
    });
  });
});
