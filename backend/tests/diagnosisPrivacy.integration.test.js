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

describeDb("diagnosis: what the external model receives, and how it is explained (integration)", () => {
  let request;
  let prisma;
  let token;
  let patientId;
  const realFetch = global.fetch;
  let sent;

  const modelAnswer = {
    differentials: [
      { diagnosis: "Acute coronary syndrome", confidence: 0.6, reasoning: "Exertional chest pain with risk factors", evidenceFor: ["chest pain", "hypertension"], evidenceAgainst: ["no ECG yet"], recommendedNextTests: ["ECG", "Troponin"], urgency: "urgent" },
    ],
  };

  const mockModel = (path) => {
    sent = [];
    global.fetch = jest.fn(async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) });
      if (!String(url).endsWith(path)) return { status: 404, ok: false, text: async () => "" };
      return { status: 200, ok: true, json: async () => modelAnswer };
    });
  };

  const diagnose = (body = {}) =>
    request
      .post("/api/clinical-support/diagnosis")
      .set({ Authorization: `Bearer ${token}` })
      .send({ patientId, chiefComplaint: "Chest pain", symptoms: ["chest pain", "sweating"], vitals: "BP 150/95", ...body });

  beforeAll(async () => {
    // these cases cover the external engine, which runs only when chosen explicitly (Claude is the default)
    process.env.DIAGNOSIS_PROVIDER = "external";
    process.env.AI_ENGINE_URL = "http://model.test";
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    const { seedReferenceRanges } = require("../database/seedReferenceRanges");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","FollowUp","AuditLog","Session","RiskAssessment","PrescriptionRecord","LabResult","LabReport","Vitals","Visit","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    await seedReferenceRanges();
    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    token = await tokenFor(prisma, doctor.id);
    patientId = (
      await prisma.patient.create({
        data: {
          fullName: "Zaheer Ahmed Siddiqui",
          cnic: "35202-7654321-9",
          phoneNumber: "0333-5551234",
          dateOfBirth: new Date("1971-03-09"),
          gender: "MALE",
          bloodGroup: "AB-",
          weight: 82,
          chronicDiseases: "Hypertension",
          allergies: "",
          assignedDoctorId: doctor.id,
          createdByReceptionistId: reception.id,
        },
      })
    ).id;
    await prisma.vitals.create({ data: { patientId, recordedById: doctor.id, systolicBp: 150, diastolicBp: 95 } });
    const lab = await prisma.labReport.create({ data: { patientId, enteredById: doctor.id, reportDate: new Date() } });
    await prisma.labResult.create({ data: { labReportId: lab.id, testCode: "K", testName: "Potassium", value: 4.2, unit: "mmol/L", flag: "NORMAL" } });
  });

  afterAll(async () => {
    global.fetch = realFetch;
    delete process.env.AI_ENGINE_URL;
    delete process.env.DIAGNOSIS_PROVIDER;
    await prisma.$disconnect();
  });

  afterEach(() => {
    global.fetch = realFetch;
  });

  const IDENTIFIERS = /Zaheer|Siddiqui|35202|7654321|0333|5551234|1971|AB-|"id":|fullName|dateOfBirth|cnic|phoneNumber|bloodGroup/i;

  test("the full-payload endpoint receives no direct identifiers", async () => {
    mockModel("/predict");
    const res = await diagnose();
    expect(res.status).toBe(200);
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe("http://model.test/predict");
    expect(JSON.stringify(sent[0].body)).not.toMatch(IDENTIFIERS);
    expect(sent[0].body.patient).toEqual({ age: expect.any(Number), gender: "MALE", weight: 82, chronicDiseases: "Hypertension" });
    expect(sent[0].body.clinicalInput.symptoms).toEqual(["chest pain", "sweating"]);
  });

  test("the reduced Colab payload carries no identifiers either", async () => {
    mockModel("/api/diagnose");
    const res = await diagnose();
    expect(res.status).toBe(200);
    const colab = sent.find((s) => s.url.endsWith("/api/diagnose"));
    expect(JSON.stringify(colab.body)).not.toMatch(IDENTIFIERS);
    expect(Object.keys(colab.body).sort()).toEqual(["age", "history", "labs", "sex", "symptoms", "vitals"]);
  });

  test("the differential endpoint is minimised too", async () => {
    mockModel("/predict");
    const res = await request.get(`/api/clinical-support/patients/${patientId}/differential`).set({ Authorization: `Bearer ${token}` });
    expect(res.status).toBe(200);
    expect(JSON.stringify(sent[0].body)).not.toMatch(IDENTIFIERS);
  });

  test("the response explains what the model was given and what it was not", async () => {
    mockModel("/predict");
    const { support } = (await diagnose()).body;
    const e = support.explainability;
    expect(e.inputsSent.map((i) => i.label)).toEqual(expect.arrayContaining(["Age", "Sex", "Symptoms", "Chronic conditions", "Chief complaint"]));
    expect(e.inputsSent.find((i) => i.label === "Symptoms").value).toBe("chest pain, sweating");
    expect(e.inputsEmpty).toEqual(expect.arrayContaining(["Allergies"]));
    expect(e.notSent.join(" ")).toMatch(/Laboratory results/);
    expect(e.recordedButNotSent).toEqual(["1 lab result on record", "1 vitals record on record"]);
    expect(e.method).toMatch(/does not expose feature weights/);
    // and the model's own evidence for and against is passed through
    expect(support.differentials[0]).toMatchObject({ evidenceFor: ["chest pain", "hypertension"], evidenceAgainst: ["no ECG yet"] });
  });

  test("text the reduced service cuts off is reported, not claimed as sent", async () => {
    mockModel("/api/diagnose");
    const { support } = (await diagnose({ additionalNotes: "lab paste ".repeat(60), vitals: "BP 150/95 ".repeat(30), symptoms: Array.from({ length: 40 }, (_, i) => `symptom number ${i}`) })).body;
    const cut = support.explainability.truncated.join(" ");
    expect(cut).toMatch(/Additional notes \(only the first 320 characters/);
    expect(cut).toMatch(/Vitals \(only the first 200 characters/);
    expect(cut).toMatch(/Symptoms \(only the first 260 characters/);
    const colab = sent.find((s) => s.url.endsWith("/api/diagnose")).body;
    expect(colab.labs.length).toBeLessThanOrEqual(323);
    expect(colab.vitals.length).toBeLessThanOrEqual(203);
  });

  test("nothing is reported as cut when everything fits, and the full-payload service reports none", async () => {
    mockModel("/api/diagnose");
    expect((await diagnose()).body.support.explainability.truncated).toEqual([]);
    mockModel("/predict");
    expect((await diagnose({ additionalNotes: "x".repeat(900) })).body.support.explainability.truncated).toEqual([]);
  });

  test("a failure counting the records does not lose the model's answer", async () => {
    mockModel("/predict");
    const spy = jest.spyOn(prisma.labResult, "count").mockRejectedValue(new Error("db down"));
    const res = await diagnose();
    spy.mockRestore();
    expect(res.status).toBe(200);
    expect(res.body.support.explainability.recordedButNotSent).toEqual([]);
    expect(res.body.support.differentials[0].diagnosis).toBe("Acute coronary syndrome");
  });

  test("on the reduced service the explanation says the chief complaint was not sent", async () => {
    mockModel("/api/diagnose");
    const { support } = (await diagnose()).body;
    expect(support.explainability.inputsSent.map((i) => i.label)).not.toContain("Chief complaint");
    expect(support.explainability.notSent.join(" ")).toMatch(/Chief complaint/);
  });
});
