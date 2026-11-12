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

const binaryParser = (res, callback) => {
  const chunks = [];
  res.on("data", (chunk) => chunks.push(chunk));
  res.on("end", () => callback(null, Buffer.concat(chunks)));
};

describeDb("consultation note PDF (integration)", () => {
  let request;
  let prisma;
  let seedReferenceRanges;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "City Hospital", ...data } });
  const note = (patientId, who = "doctor", query = {}) =>
    request.get(`/api/clinical-data/patient/${patientId}/consultation-note`).query(query).set(auth(who)).buffer(true).parse(binaryParser);

  const makePatient = (over = {}) =>
    prisma.patient.create({
      data: {
        fullName: "Muhammad Ali Khan",
        dateOfBirth: new Date("1985-05-01"),
        gender: "MALE",
        phoneNumber: "0300-1234567",
        cnic: "35202-1111111-1",
        bloodGroup: "O+",
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
        ...over,
      },
    });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    ({ seedReferenceRanges } = require("../database/seedReferenceRanges"));

    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","LabResult","LabReport","Vitals","Visit","PrescriptionRecord","DiagnosisReport","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    await seedReferenceRanges();

    const doctor = await makeUser({ fullName: "Sara Ahmed", email: "a@t.io", role: "DOCTOR" });
    const otherDoctor = await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, otherDoctor: otherDoctor.id, reception: reception.id });
    tokens.doctor = await tokenFor(prisma, doctor.id);
    tokens.otherDoctor = await tokenFor(prisma, otherDoctor.id);
    tokens.reception = await tokenFor(prisma, reception.id);

    ids.patient = (await makePatient()).id;
    ids.otherPatient = (await makePatient({ fullName: "Another Person", cnic: "35202-2222222-2" })).id;

    ids.diagnosis = (
      await prisma.diagnosisReport.create({
        data: {
          patientId: ids.patient,
          doctorId: ids.doctor,
          chiefComplaint: "Cough and fever for 3 days",
          symptomsText: "Productive cough",
          differentials: JSON.stringify([{ rank: 1, diagnosis: "Pneumonia", confidence: 78, urgency: "urgent" }]),
        },
      })
    ).id;
    ids.visit = (await prisma.visit.create({ data: { patientId: ids.patient, doctorId: ids.doctor, summary: "Crackles at left base", plan: "Chest X-ray" } })).id;
    ids.prescription = (
      await prisma.prescriptionRecord.create({
        data: {
          patientId: ids.patient,
          doctorId: ids.doctor,
          drugs: JSON.stringify([{ drugName: "Azithromycin", dose: "500 mg", route: "Oral", frequency: "Once daily", duration: "3 days" }]),
        },
      })
    ).id;
    await prisma.vitals.create({ data: { patientId: ids.patient, recordedById: ids.doctor, systolicBp: 128, diastolicBp: 82, spo2: 93 } });

    const labs = await request
      .post("/api/clinical-data/labs")
      .set(auth("doctor"))
      .send({ patientId: ids.patient, results: [{ testCode: "HB", value: 6.5 }, { testCode: "CRP", value: 84 }] });
    expect(labs.status).toBe(201);

    ids.otherDiagnosis = (
      await prisma.diagnosisReport.create({
        data: {
          patientId: ids.otherPatient,
          doctorId: ids.doctor,
          chiefComplaint: "Someone else's complaint",
          symptomsText: "x",
          differentials: "[]",
        },
      })
    ).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("a doctor gets a PDF built from the patient's latest records", async () => {
    const res = await note(ids.patient);
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/application\/pdf/);
    expect(res.headers["content-disposition"]).toContain(`consultation-note-${ids.patient}.pdf`);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.subarray(0, 5).toString()).toBe("%PDF-");
    expect(res.body.length).toBeGreaterThan(1500);
  });

  test("explicit ids select records, and they must belong to this patient", async () => {
    const ok = await note(ids.patient, "doctor", { diagnosisId: ids.diagnosis, visitId: ids.visit, prescriptionId: ids.prescription });
    expect(ok.status).toBe(200);

    const foreign = await note(ids.patient, "doctor", { diagnosisId: ids.otherDiagnosis });
    expect(foreign.status).toBe(404);
  });

  test("another doctor cannot print a note for a patient who is not theirs", async () => {
    expect((await note(ids.patient, "otherDoctor")).status).toBe(403);
  });

  test("receptionists and signed-out users are refused", async () => {
    expect((await note(ids.patient, "reception")).status).toBe(403);
    const anonymous = await request.get(`/api/clinical-data/patient/${ids.patient}/consultation-note`);
    expect(anonymous.status).toBe(401);
  });

  test("a patient with no diagnosis, visit or prescription gets a clear 404", async () => {
    const empty = await makePatient({ fullName: "Fresh Patient", cnic: "35202-3333333-3" });
    const res = await note(empty.id);
    expect(res.status).toBe(404);
  });

  test("unknown patients are 404 and malformed ids are 400", async () => {
    expect((await note(999999)).status).toBe(404);
    expect((await note(ids.patient, "doctor", { diagnosisId: "abc" })).status).toBe(400);
    expect((await note("abc")).status).toBe(400);
  });

  test("the note is built from this patient's data only", async () => {
    const res = await note(ids.patient);
    expect(res.status).toBe(200);
    expect(res.body.toString("latin1")).not.toContain("Someone else");
  });
});
