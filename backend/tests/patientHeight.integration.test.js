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

describeDb("patient height feeds BMI and the calculators (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  let cnicCounter = 0;
  const newPatient = (over = {}) => ({
    fullName: "Height Patient",
    dateOfBirth: "1980-01-01",
    gender: "MALE",
    phoneNumber: `0300-11${String(cnicCounter).padStart(5, "0")}`,
    cnic: `35202-${String((cnicCounter += 1)).padStart(7, "0")}-1`,
    bloodGroup: "O+",
    weight: 80,
    confirmDuplicate: true,
    ...over,
  });
  const create = (over) => request.post("/api/patients").set(auth("reception")).send(newPatient(over));
  const inputs = async (patientId) => {
    const res = await request.get(`/api/predictive/patients/${patientId}/inputs`).set(auth("doctor"));
    expect(res.status).toBe(200);
    return res.body.inputs ?? res.body;
  };

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "RiskAssessment","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    tokens.doctor = await tokenFor(prisma, doctor.id);
    tokens.reception = await tokenFor(prisma, reception.id);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function assignedPatient(over) {
    const res = await create(over);
    expect(res.status).toBe(201);
    const patientId = res.body.patient.id;
    await prisma.patient.update({ where: { id: patientId }, data: { assignedDoctorId: ids.doctor } });
    return patientId;
  }

  describe("recording height", () => {
    test("is stored when a patient is registered and returned with the patient", async () => {
      const res = await create({ heightCm: 172 });
      expect(res.status).toBe(201);
      expect(res.body.patient.heightCm).toBe(172);

      const fetched = await request.get(`/api/patients/${res.body.patient.id}`).set(auth("reception"));
      expect(fetched.body.patient.heightCm).toBe(172);
    });

    test("is optional and stored as empty when left blank", async () => {
      const blank = await create({ heightCm: "" });
      expect(blank.status).toBe(201);
      expect(blank.body.patient.heightCm).toBeNull();
      const missing = await create();
      expect(missing.body.patient.heightCm).toBeNull();
    });

    test.each([["49.9"], ["260.1"], ["abc"], ["-170"]])("rejects %p", async (heightCm) => {
      expect((await create({ heightCm })).status).toBe(400);
    });

    test("can be corrected and cleared on update", async () => {
      const created = await create({ heightCm: 150 });
      const id = created.body.patient.id;

      const updated = await request.put(`/api/patients/${id}`).set(auth("reception")).send(newPatient({ cnic: created.body.patient.cnic ?? undefined, heightCm: 168 }));
      expect(updated.status).toBe(200);
      expect(updated.body.patient.heightCm).toBe(168);

      const cleared = await request.put(`/api/patients/${id}`).set(auth("reception")).send(newPatient({ cnic: created.body.patient.cnic ?? undefined, heightCm: "" }));
      expect(cleared.body.patient.heightCm).toBeNull();
    });
  });

  describe("using height", () => {
    test("BMI is derived from the record without anyone typing a height", async () => {
      const id = await assignedPatient({ heightCm: 180, weight: 81 });
      const result = await inputs(id);
      expect(result.features.bmi).toBe(25);
      expect(result.provenance.bmi.source).toBe("derived");
      expect(result.heightCm).toBe(180);
    });

    test("the calculators start from the recorded height", async () => {
      const id = await assignedPatient({ heightCm: 165, weight: 66 });
      const res = await request.get(`/api/decision-support/patients/${id}/calculator-inputs`).set(auth("doctor"));
      expect(res.status).toBe(200);
      expect(res.body.inputs.heightCm).toBe(165);
    });

    test("a height typed for one assessment beats the record, which beats an older typed height", async () => {
      const id = await assignedPatient({ heightCm: 180, weight: 81 });
      process.env.RISK_ASSESS_MIN_INTERVAL_MS = "0";
      try {
        const typed = await request.post(`/api/predictive/patients/${id}/assess`).set(auth("doctor")).send({ overrides: { heightCm: 200 } });
        expect(typed.status).toBe(201);
        expect(typed.body.inputs.features.bmi).toBe(20.3);

        // the typed 200 is remembered by earlier code; the record's 180 must win now
        const afterwards = await inputs(id);
        expect(afterwards.heightCm).toBe(180);
        expect(afterwards.features.bmi).toBe(25);
      } finally {
        delete process.env.RISK_ASSESS_MIN_INTERVAL_MS;
      }
    });

    test("says where the height came from, so the screen can show it", async () => {
      const recorded = await assignedPatient({ heightCm: 180, weight: 81 });
      expect((await inputs(recorded)).provenance.heightCm).toMatchObject({ source: "patient" });

      const none = await assignedPatient({ weight: 81 });
      expect((await inputs(none)).provenance.heightCm).toBeUndefined();
    });

    test("an older patient whose height was only ever typed is labelled as entered by a doctor", async () => {
      const id = await assignedPatient({ weight: 81 });
      process.env.RISK_ASSESS_MIN_INTERVAL_MS = "0";
      try {
        await request.post(`/api/predictive/patients/${id}/assess`).set(auth("doctor")).send({ overrides: { heightCm: 170 } });
      } finally {
        delete process.env.RISK_ASSESS_MIN_INTERVAL_MS;
      }
      const after = await inputs(id);
      expect(after.heightCm).toBe(170);
      expect(after.provenance.heightCm).toMatchObject({ source: "clinician" });
    });

    test("without any height there is no BMI, and no invented one", async () => {
      const id = await assignedPatient({ weight: 81 });
      const result = await inputs(id);
      expect(result.features.bmi).toBeUndefined();
      expect(result.heightCm).toBeNull();
    });

    test("a height recorded later is picked up by the next look", async () => {
      const id = await assignedPatient({ weight: 70 });
      expect((await inputs(id)).features.bmi).toBeUndefined();
      await prisma.patient.update({ where: { id }, data: { heightCm: 175 } });
      expect((await inputs(id)).features.bmi).toBe(22.9);
    });
  });
});
