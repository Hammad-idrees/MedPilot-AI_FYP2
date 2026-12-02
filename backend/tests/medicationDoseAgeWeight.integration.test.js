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

// The date of birth of someone who is `years` old today, `days` days after their birthday (negative: before it), in UTC.
const born = (years, days = 0) => {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear() - years, now.getUTCMonth(), now.getUTCDate() - days));
};

// Age and weight reach the dose check through the real service: a child's prescription cannot be saved as "checked", and a
// dose per kg uses the newest measured weight.
describeDb("dose checks that depend on age and weight (integration)", () => {
  let request;
  let prisma;
  const token = {};
  const ids = {};
  const auth = () => ({ Authorization: `Bearer ${token.doctor}` });
  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const makePatient = (key, n, data) =>
    prisma.patient
      .create({
        data: {
          fullName: key, gender: "MALE", phoneNumber: `0300-000000${n}`, cnic: `35202-000000${n}-1`, bloodGroup: "O+",
          createdByReceptionistId: ids.reception, assignedDoctorId: ids.doctor, ...data,
        },
      })
      .then((p) => {
        ids[key] = p.id;
      });
  const check = (patientId, prescription) => request.post("/api/medication-safety/check").set(auth()).send({ patientId, prescription });
  const save = (patientId, drugs, extra = {}) => request.post("/api/patient-records/prescription").set(auth()).send({ patientId, drugs, ...extra });

  const amoxicillin = { drugName: "Amoxicillin", dose: "250 mg", frequency: "Three times daily" };
  const rifampicin = { drugName: "Rifampicin", dose: "600 mg", frequency: "Once daily" };

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "Vitals","Alert","PrescriptionRecord","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    ids.doctor = doctor.id;
    ids.reception = reception.id;
    token.doctor = await tokenFor(prisma, doctor.id);

    await makePatient("adult", 1, { dateOfBirth: born(40, 30), weight: 70 });
    await makePatient("child", 2, { dateOfBirth: born(9, 30), weight: 28 });
    await makePatient("turnedEighteenToday", 3, { dateOfBirth: born(18, 0), weight: 60 });
    await makePatient("eighteenTomorrow", 4, { dateOfBirth: born(18, -1), weight: 60 });
    await makePatient("noVitals", 5, { dateOfBirth: born(40, 30), weight: 70 });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("a patient under 18", () => {
    test("the drug is listed as not checked with the reason, the result is not safe, and the row carries no adult verdict", async () => {
      const res = await check(ids.child, [amoxicillin]);
      expect(res.status).toBe(200);
      const { summary, dosing } = res.body.result;
      expect(summary.safe).toBe(false);
      expect(summary.doseUnchecked).toEqual([{ drug: "Amoxicillin", reason: expect.stringMatching(/under 18/) }]);
      expect(dosing[0]).toMatchObject({ status: "adult-only", worstStatus: "adult-only" });
      expect(res.body.result.flags.some((f) => f.id.startsWith("dose:paediatric:amoxicillin"))).toBe(true);
    });

    test("saving it needs the prescriber to acknowledge it, on the server; acknowledging saves it", async () => {
      const refused = await save(ids.child, [amoxicillin]);
      expect(refused.status).toBe(409);
      expect(refused.body.code).toBe("UNACKNOWLEDGED_UNCHECKED");
      expect(refused.body.unchecked.doseUnchecked[0]).toMatchObject({ drug: "Amoxicillin", reason: expect.stringMatching(/under 18/) });

      const saved = await save(ids.child, [amoxicillin], { uncheckedAcknowledged: true });
      expect(saved.status).toBe(201);
    });

    test("the same prescription for an adult is safe and saves without acknowledgement", async () => {
      const res = await check(ids.adult, [amoxicillin]);
      expect(res.body.result.summary.safe).toBe(true);
      expect((await save(ids.adult, [amoxicillin])).status).toBe(201);
    });
  });

  describe("the 18th birthday", () => {
    test("on the birthday the patient is an adult; the day before, still a child", async () => {
      const adult = await check(ids.turnedEighteenToday, [amoxicillin]);
      expect(adult.body.result.summary.doseUnchecked).toEqual([]);
      const child = await check(ids.eighteenTomorrow, [amoxicillin]);
      expect(child.body.result.summary.doseUnchecked).toHaveLength(1);
    });
  });

  describe("a dose per kg", () => {
    test("without any measured weight, the weight on the profile is used and has no date", async () => {
      const res = await check(ids.noVitals, [rifampicin]);
      const perKg = res.body.result.dosing[0].perKg;
      expect(perKg).toMatchObject({ weightKg: 70, status: "ok", weightAsOf: null });
      expect(perKg.mgPerKgDaily).toBeCloseTo(8.57, 2);
    });

    test("the newest measured weight is used instead, with its date, and a newer visit without a weight does not hide it", async () => {
      const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
      await prisma.vitals.create({ data: { patientId: ids.noVitals, recordedById: ids.doctor, weightKg: 45, recordedAt: yesterday } });
      await prisma.vitals.create({ data: { patientId: ids.noVitals, recordedById: ids.doctor, heartRate: 80, recordedAt: new Date() } });

      const res = await check(ids.noVitals, [rifampicin]);
      const row = res.body.result.dosing[0];
      expect(row.perKg).toMatchObject({ weightKg: 45, status: "high", weightAsOf: yesterday.toISOString().slice(0, 10) });
      expect(row.worstStatus).toBe("high");
      const flag = res.body.result.flags.find((f) => f.id.startsWith("weightdose:rifampicin:high"));
      expect(flag.message).toMatch(/weight recorded \d{4}-\d{2}-\d{2}/);
    });

    test("an older measurement does not replace a newer one", async () => {
      const lastYear = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
      await prisma.vitals.create({ data: { patientId: ids.noVitals, recordedById: ids.doctor, weightKg: 90, recordedAt: lastYear } });
      const res = await check(ids.noVitals, [rifampicin]);
      expect(res.body.result.dosing[0].perKg.weightKg).toBe(45);
    });
  });
});
