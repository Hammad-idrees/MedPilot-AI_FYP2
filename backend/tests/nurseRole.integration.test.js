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

const ENGINE_URL = "http://risk-engine.test";
const realFetch = global.fetch;

const mlOk = (condition, probability) => ({
  condition,
  label: condition,
  status: "ok",
  probability,
  prevalence: 0.35,
  drivers: [],
  imputed: [],
  outOfRange: [],
  model: { type: "logistic_regression", trainedOn: "test", cvAuc: 0.84, caveat: "test caveat" },
});

let cnicCounter = 0;
const nextCnic = () => `35202-${String((cnicCounter += 1)).padStart(7, "0")}-9`;

describeDb("nurse role (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const stubEngine = (diabetes = 0.1) => {
    global.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ modelVersion: "v1", ignoredFields: [], results: [mlOk("diabetes", diabetes), mlOk("heart", 0.1), mlOk("kidney", 0.1)] }),
    }));
  };

  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const makePatient = (data) =>
    prisma.patient.create({
      data: {
        gender: "MALE",
        phoneNumber: "0300",
        bloodGroup: "O+",
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctorA,
        dateOfBirth: new Date("1966-03-01"),
        cnic: nextCnic(),
        ...data,
      },
    });

  const vitals = (patientId, who = "nurse") => request.post("/api/clinical-data/vitals").set(auth(who)).send({ patientId, systolicBp: 130, weightKg: 80 });
  const labs = (patientId, who = "nurse") =>
    request
      .post("/api/clinical-data/labs")
      .set(auth(who))
      .send({ patientId, results: [{ testCode: "CHOL", value: 190, unit: "mg/dL" }] });
  const putProfile = (patientId, who = "nurse") => request.put(`/api/predictive/patients/${patientId}/profile`).set(auth(who)).send({ waistCm: 98 });
  const assess = (patientId, who = "nurse") => request.post(`/api/predictive/patients/${patientId}/assess`).set(auth(who)).send({ overrides: {} });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","Alert","NurseDoctorLink","RiskProfile","RiskAssessment","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const [doctorA, doctorB, reception, admin, nurse, lone] = [
      await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" }),
      await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" }),
      await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" }),
      await makeUser({ fullName: "Admin", email: "admin@t.io", role: "SYSTEM_ADMIN" }),
      await makeUser({ fullName: "Nurse N", email: "n@t.io", role: "NURSE" }),
      await makeUser({ fullName: "Nurse Unlinked", email: "u@t.io", role: "NURSE" }),
    ];
    Object.assign(ids, { doctorA: doctorA.id, doctorB: doctorB.id, reception: reception.id, admin: admin.id, nurse: nurse.id, lone: lone.id });
    await prisma.nurseDoctorLink.create({ data: { nurseId: nurse.id, doctorId: doctorA.id } });
    for (const [key, user] of [["doctorA", doctorA], ["doctorB", doctorB], ["reception", reception], ["admin", admin], ["nurse", nurse], ["lone", lone]]) {
      tokens[key] = await tokenFor(prisma, user.id);
    }
    ids.mine = (await makePatient({ fullName: "Linked Patient" })).id;
    ids.theirs = (await makePatient({ fullName: "Other Doctors Patient", assignedDoctorId: doctorB.id })).id;
    ids.unassigned = (await makePatient({ fullName: "Unassigned Patient", assignedDoctorId: null })).id;
  });

  beforeEach(() => {
    process.env.RISK_ENGINE_URL = ENGINE_URL;
    stubEngine();
  });
  afterEach(() => {
    global.fetch = realFetch;
  });
  afterAll(async () => {
    delete process.env.RISK_ENGINE_URL;
    await prisma.$disconnect();
  });

  describe("which patients a nurse can open", () => {
    test("the nurse's list holds the linked doctor's patients only, with no phone number or national ID", async () => {
      const res = await request.get("/api/patients/nurse").set(auth("nurse"));
      expect(res.status).toBe(200);
      expect(res.body.patients.map((p) => p.fullName)).toEqual(["Linked Patient"]);
      expect(res.body.patients[0].assignedDoctor.fullName).toBe("Dr A");
      expect(res.body.patients[0]).not.toHaveProperty("cnic");
      expect(res.body.patients[0]).not.toHaveProperty("phoneNumber");
    });

    test("a nurse with no linked doctor sees nobody", async () => {
      const res = await request.get("/api/patients/nurse").set(auth("lone"));
      expect(res.status).toBe(200);
      expect(res.body.patients).toEqual([]);
    });

    test("other roles cannot use the nurse list", async () => {
      expect((await request.get("/api/patients/nurse").set(auth("doctorA"))).status).toBe(403);
      expect((await request.get("/api/patients/nurse").set(auth("reception"))).status).toBe(403);
    });
  });

  describe("vitals and labs", () => {
    test("a nurse records vitals and enters labs for a linked doctor's patient, and the author is the nurse", async () => {
      const v = await vitals(ids.mine);
      expect(v.status).toBe(201);
      expect(v.body.vitals?.recordedById ?? v.body.recordedById).toBe(ids.nurse);
      const l = await labs(ids.mine);
      expect(l.status).toBe(201);
      const stored = await prisma.labReport.findFirst({ where: { patientId: ids.mine }, orderBy: { id: "desc" } });
      expect(stored.enteredById).toBe(ids.nurse);
    });

    test("a nurse cannot record vitals or labs for another doctor's patient or an unassigned patient", async () => {
      for (const patientId of [ids.theirs, ids.unassigned]) {
        expect((await vitals(patientId)).status).toBe(403);
        expect((await labs(patientId)).status).toBe(403);
      }
      expect(await prisma.vitals.count({ where: { patientId: { in: [ids.theirs, ids.unassigned] } } })).toBe(0);
    });

    test("an unlinked nurse cannot record anything", async () => {
      expect((await vitals(ids.mine, "lone")).status).toBe(403);
    });

    test("a nurse can read the vitals and lab lists of a linked patient, and not of another", async () => {
      expect((await request.get(`/api/clinical-data/patient/${ids.mine}/vitals`).set(auth("nurse"))).status).toBe(200);
      expect((await request.get(`/api/clinical-data/patient/${ids.mine}/labs`).set(auth("nurse"))).status).toBe(200);
      expect((await request.get(`/api/clinical-data/patient/${ids.theirs}/vitals`).set(auth("nurse"))).status).toBe(403);
      expect((await request.get(`/api/clinical-data/reference-ranges`).set(auth("nurse"))).status).toBe(200);
    });
  });

  describe("risk profile and risk assessments", () => {
    test("a nurse edits and reads the risk profile of a linked patient, and the edit is attributed to the nurse", async () => {
      const put = await putProfile(ids.mine);
      expect(put.status).toBe(200);
      const get = await request.get(`/api/predictive/patients/${ids.mine}/profile`).set(auth("nurse"));
      expect(get.status).toBe(200);
      expect(get.body.profile.waistCm).toBe(98);
      expect((await prisma.riskProfile.findUnique({ where: { patientId: ids.mine } })).updatedById).toBe(ids.nurse);
    });

    test("a nurse cannot touch the profile of a patient who belongs to another doctor", async () => {
      expect((await putProfile(ids.theirs)).status).toBe(403);
      expect((await request.get(`/api/predictive/patients/${ids.theirs}/profile`).set(auth("nurse"))).status).toBe(403);
    });

    test("an assessment run by a nurse belongs to the assigned doctor, records the nurse as who ran it, and a high result alerts the doctor, not the nurse", async () => {
      stubEngine(0.9);
      const res = await assess(ids.mine);
      expect(res.status).toBe(201);
      const saved = await prisma.riskAssessment.findFirst({ where: { patientId: ids.mine }, orderBy: { id: "desc" } });
      expect(saved.doctorId).toBe(ids.doctorA);
      expect(saved.performedById).toBe(ids.nurse);
      const alerts = await prisma.alert.findMany({ where: { patientId: ids.mine } });
      expect(alerts.length).toBeGreaterThan(0);
      expect(alerts.every((a) => a.recipientId === ids.doctorA)).toBe(true);
    });

    test("an assessment run by the doctor still has no performedById", async () => {
      const res = await assess(ids.mine, "doctorA");
      expect(res.status).toBe(201);
      const saved = await prisma.riskAssessment.findFirst({ where: { patientId: ids.mine }, orderBy: { id: "desc" } });
      expect(saved.doctorId).toBe(ids.doctorA);
      expect(saved.performedById).toBeNull();
    });

    test("a nurse cannot run an assessment for another doctor's patient", async () => {
      expect((await assess(ids.theirs)).status).toBe(403);
    });

    test("a nurse can read the assessment history and published scores of a linked patient", async () => {
      expect((await request.get(`/api/predictive/patients/${ids.mine}/history`).set(auth("nurse"))).status).toBe(200);
      expect((await request.get(`/api/predictive/patients/${ids.mine}/published-scores`).set(auth("nurse"))).status).toBe(200);
    });
  });

  describe("what stays with the doctor", () => {
    test.each([
      ["get", "/api/predictive/cohort"],
      ["get", "/api/predictive/cohort/triage"],
      ["get", "/api/predictive/models"],
      ["get", "/api/predictive/patients/MINE/next-tests"],
      ["get", "/api/predictive/patients/MINE/medication-risks"],
      ["post", "/api/predictive/patients/MINE/what-if"],
      ["post", "/api/predictive/patients/MINE/care-gaps/follow-up"],
      ["get", "/api/patients/my"],
      ["get", "/api/clinical-data/patient/MINE/overview"],
      ["get", "/api/clinical-data/patient/MINE/visits"],
      ["post", "/api/clinical-data/visits"],
      ["get", "/api/predictive/settings"],
      ["get", "/api/patient-records/patient/MINE"],
    ])("a nurse is refused: %s %s", async (method, path) => {
      const res = await request[method](path.replace("MINE", String(ids.mine))).set(auth("nurse")).send({});
      expect([401, 403]).toContain(res.status);
    });

    test("a nurse cannot register, assign or delete patients", async () => {
      expect((await request.post("/api/patients").set(auth("nurse")).send({})).status).toBe(403);
      expect((await request.delete(`/api/patients/${ids.mine}`).set(auth("nurse"))).status).toBe(403);
    });
  });

  describe("access follows the link and the role", () => {
    test("removing a link removes the access at once", async () => {
      const temp = await makeUser({ fullName: "Nurse Temp", email: "t@t.io", role: "NURSE" });
      const token = await tokenFor(prisma, temp.id);
      await prisma.nurseDoctorLink.create({ data: { nurseId: temp.id, doctorId: ids.doctorA } });
      const send = () => request.post("/api/clinical-data/vitals").set({ Authorization: `Bearer ${token}` }).send({ patientId: ids.mine, heartRate: 70 });
      expect((await send()).status).toBe(201);
      await prisma.nurseDoctorLink.delete({ where: { nurseId_doctorId: { nurseId: temp.id, doctorId: ids.doctorA } } });
      expect((await send()).status).toBe(403);
    });

    test("a user whose role was changed away from NURSE loses access even though the link row is still there", async () => {
      const temp = await makeUser({ fullName: "Was Nurse", email: "w@t.io", role: "NURSE" });
      await prisma.nurseDoctorLink.create({ data: { nurseId: temp.id, doctorId: ids.doctorA } });
      const token = await tokenFor(prisma, temp.id);
      await prisma.user.update({ where: { id: temp.id }, data: { role: "STUDENT" } });
      const res = await request.put(`/api/predictive/patients/${ids.mine}/profile`).set({ Authorization: `Bearer ${token}` }).send({ waistCm: 90 });
      expect(res.status).toBe(403);
    });

    test("a doctor still cannot act on another doctor's patient", async () => {
      expect((await assess(ids.theirs, "doctorA")).status).toBe(403);
    });
  });

  describe("accounts", () => {
    const create = (body, who = "admin") =>
      request
        .post("/api/auth/admin/create-staff")
        .set(auth(who))
        .send({ fullName: "New Nurse", email: "new.nurse@t.io", password: "Password123!", phoneNumber: "0300", hospital: "H", role: "NURSE", ...body });

    test("the admin creates a nurse linked to a doctor, and the nurse can then sign in to the patient list", async () => {
      const res = await create({ doctorIds: [ids.doctorB] });
      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe("NURSE");
      expect(res.body.user.nurseLinks.map((l) => l.doctor.id)).toEqual([ids.doctorB]);
      const token = await tokenFor(prisma, res.body.user.id);
      const list = await request.get("/api/patients/nurse").set({ Authorization: `Bearer ${token}` });
      expect(list.body.patients.map((p) => p.fullName)).toEqual(["Other Doctors Patient"]);
    });

    test("a nurse needs at least one doctor, and every id must be a doctor", async () => {
      expect((await create({ email: "x1@t.io" })).status).toBe(400);
      expect((await create({ email: "x2@t.io", doctorIds: [] })).status).toBe(400);
      expect((await create({ email: "x3@t.io", doctorIds: [ids.reception] })).status).toBe(400);
      expect((await create({ email: "x4@t.io", doctorIds: [999999] })).status).toBe(400);
      expect(await prisma.user.count({ where: { email: { in: ["x1@t.io", "x2@t.io", "x3@t.io", "x4@t.io"] } } })).toBe(0);
    });

    test("only the system admin can create a nurse", async () => {
      expect((await create({ email: "y@t.io", doctorIds: [ids.doctorA] }, "doctorA")).status).toBe(403);
      expect((await create({ email: "y@t.io", doctorIds: [ids.doctorA] }, "nurse")).status).toBe(403);
    });

    test("the admin replaces the doctors a nurse works for, and the change shows in the patient list", async () => {
      const put = await request.put(`/api/admin/users/${ids.lone}/doctors`).set(auth("admin")).send({ doctorIds: [ids.doctorA, ids.doctorB] });
      expect(put.status).toBe(200);
      expect(put.body.user.nurseLinks.map((l) => l.doctor.id).sort()).toEqual([ids.doctorA, ids.doctorB].sort());
      const token = await tokenFor(prisma, ids.lone);
      const both = await request.get("/api/patients/nurse").set({ Authorization: `Bearer ${token}` });
      expect(both.body.patients).toHaveLength(2);
      await request.put(`/api/admin/users/${ids.lone}/doctors`).set(auth("admin")).send({ doctorIds: [ids.doctorB] });
      const one = await request.get("/api/patients/nurse").set({ Authorization: `Bearer ${token}` });
      expect(one.body.patients.map((p) => p.fullName)).toEqual(["Other Doctors Patient"]);
    });

    test("doctors can be linked only to a nurse account, and only by the admin", async () => {
      expect((await request.put(`/api/admin/users/${ids.doctorB}/doctors`).set(auth("admin")).send({ doctorIds: [ids.doctorA] })).status).toBe(400);
      expect((await request.put(`/api/admin/users/${ids.lone}/doctors`).set(auth("doctorA")).send({ doctorIds: [ids.doctorA] })).status).toBe(403);
      expect((await request.put(`/api/admin/users/${ids.lone}/doctors`).set(auth("admin")).send({ doctorIds: [] })).status).toBe(400);
    });

    test("the admin cannot delete a nurse who recorded vitals, because the record must keep its author, but can delete one who did nothing", async () => {
      expect((await request.delete(`/api/admin/users/${ids.nurse}`).set(auth("admin"))).status).toBe(400);
      const idle = await makeUser({ fullName: "Idle Nurse", email: "idle@t.io", role: "NURSE" });
      await prisma.nurseDoctorLink.create({ data: { nurseId: idle.id, doctorId: ids.doctorA } });
      expect((await request.delete(`/api/admin/users/${idle.id}`).set(auth("admin"))).status).toBe(200);
      expect(await prisma.nurseDoctorLink.count({ where: { nurseId: idle.id } })).toBe(0);
    });

    test("the admin's user list can be filtered to nurses and shows their doctors", async () => {
      const res = await request.get("/api/admin/users?role=NURSE").set(auth("admin"));
      expect(res.status).toBe(200);
      expect(res.body.users.every((u) => u.role === "NURSE")).toBe(true);
      expect(res.body.users.find((u) => u.id === ids.nurse).nurseLinks[0].doctor.fullName).toBe("Dr A");
    });
  });
});
