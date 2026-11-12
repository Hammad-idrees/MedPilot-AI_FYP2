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

describeDb("patient records: diagnosis, X-ray and the combined read (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const mkPatient = (over = {}) =>
    prisma.patient.create({
      data: {
        fullName: "Muhammad Ali Khan",
        dateOfBirth: new Date("1985-05-01"),
        gender: "MALE",
        phoneNumber: "0300",
        cnic: `35202-${Math.random().toString().slice(2, 9)}-1`,
        bloodGroup: "O+",
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
        ...over,
      },
    });

  const diagnosis = (over = {}) => ({
    patientId: ids.patient,
    chiefComplaint: "Cough and fever",
    symptomsText: "cough, fever",
    vitals: "Temp 38.5",
    differentials: [{ rank: 1, diagnosis: "Pneumonia", confidence: 70, urgency: "urgent" }],
    urgentFlags: ["Low oxygen saturation"],
    notes: "Smoker",
    ...over,
  });
  const xray = (over = {}) => ({ patientId: ids.patient, findings: "Right lower zone consolidation", pathologyScores: { Pneumonia: 0.81 }, imageName: "cxr.png", ...over });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "LabDocumentResult","LabDocument","XrayReport","PrescriptionRecord","DiagnosisReport","Alert","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const other = await mk({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, other: other.id, reception: reception.id });
    for (const [key, user] of [["doctor", doctor], ["other", other], ["reception", reception]]) tokens[key] = await tokenFor(prisma, user.id);
    ids.patient = (await mkPatient()).id;
    ids.foreign = (await mkPatient({ assignedDoctorId: other.id })).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("POST /api/patient-records/diagnosis", () => {
    const save = (body, who = "doctor") => request.post("/api/patient-records/diagnosis").set(auth(who)).send(body);

    test("saves a diagnosis for an assigned patient", async () => {
      const res = await save(diagnosis());
      expect(res.status).toBe(201);
      const row = await prisma.diagnosisReport.findUnique({ where: { id: res.body.report.id } });
      expect(row).toMatchObject({ patientId: ids.patient, doctorId: ids.doctor, chiefComplaint: "Cough and fever" });
      expect(JSON.parse(row.differentials)[0].diagnosis).toBe("Pneumonia");
    });

    test("needs a patient and a chief complaint", async () => {
      expect((await save(diagnosis({ patientId: undefined }))).status).toBe(400);
      expect((await save(diagnosis({ chiefComplaint: "  " }))).status).toBe(400);
    });

    test("refuses a patient who is not assigned to the doctor", async () => {
      const res = await save(diagnosis({ patientId: ids.foreign }));
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
      expect(await prisma.diagnosisReport.count({ where: { patientId: ids.foreign } })).toBe(0);
    });

    test("only doctors may save", async () => {
      expect((await save(diagnosis(), "reception")).status).toBe(403);
      expect((await request.post("/api/patient-records/diagnosis").send(diagnosis())).status).toBe(401);
    });

    test.each([
      [{ chiefComplaint: "x".repeat(501) }, "chief complaint too long"],
      [{ symptomsText: "x".repeat(2001) }, "symptoms too long"],
      [{ notes: "x".repeat(5001) }, "notes too long"],
      [{ vitals: "x".repeat(501) }, "vitals too long"],
      [{ differentials: Array.from({ length: 21 }, () => ({ diagnosis: "x" })) }, "too many differentials"],
      [{ differentials: "not a list" }, "differentials not a list"],
      [{ urgentFlags: Array.from({ length: 21 }, () => "flag") }, "too many urgent flags"],
      [{ urgentFlags: [{ nested: true }] }, "urgent flag not text"],
      [{ patientId: "abc" }, "patient id not a number"],
    ])("rejects %p (%s)", async (override) => {
      expect((await save(diagnosis(override))).status).toBe(400);
    });
  });

  describe("POST /api/patient-records/xray", () => {
    const save = (body, who = "doctor") => request.post("/api/patient-records/xray").set(auth(who)).send(body);

    test("saves an X-ray report", async () => {
      const res = await save(xray());
      expect(res.status).toBe(201);
      const row = await prisma.xrayReport.findUnique({ where: { id: res.body.report.id } });
      expect(row).toMatchObject({ patientId: ids.patient, imageName: "cxr.png" });
      expect(JSON.parse(row.pathologyScores)).toEqual({ Pneumonia: 0.81 });
    });

    test("needs a patient and findings", async () => {
      expect((await save(xray({ patientId: undefined }))).status).toBe(400);
      expect((await save(xray({ findings: "" }))).status).toBe(400);
    });

    test("refuses a patient who is not assigned, and non-doctors", async () => {
      expect((await save(xray({ patientId: ids.foreign }))).status).toBeGreaterThanOrEqual(400);
      expect(await prisma.xrayReport.count({ where: { patientId: ids.foreign } })).toBe(0);
      expect((await save(xray(), "reception")).status).toBe(403);
    });

    test.each([
      [{ findings: "x".repeat(10001) }, "findings too long"],
      [{ imageName: "x".repeat(256) }, "image name too long"],
      [{ pathologyScores: "text" }, "scores not an object"],
      [{ pathologyScores: ["a"] }, "scores is a list"],
      [{ pathologyScores: Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`p${i}`, 0.1])) }, "too many scores"],
      [{ pathologyScores: { Pneumonia: "high" } }, "score not a number"],
    ])("rejects %p (%s)", async (override) => {
      expect((await save(xray(override))).status).toBe(400);
    });
  });

  describe("GET /api/patient-records/patient/:patientId", () => {
    const read = (patientId, who = "doctor") => request.get(`/api/patient-records/patient/${patientId}`).set(auth(who));

    test("returns the patient's records with stored JSON parsed", async () => {
      const res = await read(ids.patient);
      expect(res.status).toBe(200);
      expect(res.body.patient.id).toBe(ids.patient);
      expect(res.body.diagnoses[0].differentials[0].diagnosis).toBe("Pneumonia");
      expect(res.body.diagnoses[0].urgentFlags).toEqual(["Low oxygen saturation"]);
      expect(res.body.xrayReports[0].pathologyScores).toEqual({ Pneumonia: 0.81 });
    });

    test("includes verified scanned lab reports and leaves out pending ones", async () => {
      const base = { patientId: ids.patient, uploadedById: ids.reception, originalFileName: "r.pdf", storedFileName: "r.pdf", mimeType: "application/pdf", fileSize: 10 };
      await prisma.labDocument.create({ data: { ...base, status: "VERIFIED", verifiedAt: new Date() } });
      await prisma.labDocument.create({ data: { ...base, status: "PENDING_REVIEW" } });

      const res = await read(ids.patient);
      expect(res.body.labReports).toHaveLength(1);
      expect(res.body.labReports[0].status).toBe("VERIFIED");
    });

    test("corrupt stored JSON prints as empty instead of failing the whole read", async () => {
      await prisma.diagnosisReport.create({
        data: { patientId: ids.patient, doctorId: ids.doctor, chiefComplaint: "Legacy row", symptomsText: "", differentials: "{broken", urgentFlags: "[oops" },
      });
      await prisma.prescriptionRecord.create({ data: { patientId: ids.patient, doctorId: ids.doctor, drugs: "not json" } });
      await prisma.xrayReport.create({ data: { patientId: ids.patient, doctorId: ids.doctor, findings: "Legacy x-ray", pathologyScores: "{nope" } });

      const res = await read(ids.patient);
      expect(res.status).toBe(200);
      const legacy = res.body.diagnoses.find((d) => d.chiefComplaint === "Legacy row");
      expect(legacy).toMatchObject({ differentials: [], urgentFlags: [] });
      expect(res.body.prescriptions.find((p) => p.drugs.length === 0)).toBeDefined();
      expect(res.body.xrayReports.find((x) => x.findings === "Legacy x-ray").pathologyScores).toBeNull();
    });

    test("a stored value of the wrong type is treated as empty too", async () => {
      await prisma.diagnosisReport.create({
        data: { patientId: ids.patient, doctorId: ids.doctor, chiefComplaint: "Wrong type", symptomsText: "", differentials: '"a string"', urgentFlags: '{"a":1}' },
      });
      const res = await read(ids.patient);
      expect(res.body.diagnoses.find((d) => d.chiefComplaint === "Wrong type")).toMatchObject({ differentials: [], urgentFlags: [] });
    });

    test("another doctor's patient and non-doctors are refused", async () => {
      expect((await read(ids.foreign)).status).toBeGreaterThanOrEqual(400);
      expect((await read(ids.patient, "other")).status).toBeGreaterThanOrEqual(400);
      expect((await read(ids.patient, "reception")).status).toBe(403);
    });

    test("an unknown patient is a client error, not a crash", async () => {
      const res = await read(999999);
      expect(res.status).toBeGreaterThanOrEqual(400);
      expect(res.status).toBeLessThan(500);
    });
  });
});
