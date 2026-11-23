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

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY_MS);

let cnicCounter = 0;
const nextCnic = () => `35202-${String((cnicCounter += 1)).padStart(7, "0")}-3`;

describeDb("trajectories, care gaps and triage (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });

  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
  const makePatient = (data = {}) =>
    prisma.patient.create({
      data: {
        fullName: "Patient",
        gender: "MALE",
        phoneNumber: "0300",
        bloodGroup: "O+",
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
        dateOfBirth: new Date("1966-03-01"),
        cnic: nextCnic(),
        ...data,
      },
    });
  const addLab = (patientId, testCode, value, when, unit = "") =>
    prisma.labReport.create({
      data: {
        patientId,
        enteredById: ids.doctor,
        reportDate: when,
        results: { create: [{ testCode, testName: testCode, value, unit, flag: "NORMAL" }] },
      },
    });
  const addVitals = (patientId, when, systolicBp, diastolicBp) =>
    prisma.vitals.create({ data: { patientId, recordedById: ids.doctor, recordedAt: when, systolicBp, diastolicBp } });

  const get = (path, who = "doctor") => request.get(`/api/predictive${path}`).set(auth(who));
  const postGap = (patientId, body, who = "doctor") => request.post(`/api/predictive/patients/${patientId}/care-gaps/follow-up`).set(auth(who)).send(body);

  // a diabetic patient: HbA1c rising over two years and last done 20 days ago, creatinine rising, two raised BP readings
  const seedDiabetic = async () => {
    const patient = await makePatient({ fullName: "Diabetic Trend" });
    await prisma.riskProfile.create({ data: { patientId: patient.id, hasDiabetes: true } });
    const hba1c = [[800, 6.6], [600, 6.9], [400, 7.3], [200, 7.5], [20, 7.9]];
    for (const [days, value] of hba1c) await addLab(patient.id, "HBA1C", value, daysAgo(days), "%");
    const creat = [[700, 1.0], [600, 1.1], [500, 1.2], [400, 1.3], [300, 1.45], [200, 1.55], [100, 1.7], [60, 1.8]];
    for (const [days, value] of creat) await addLab(patient.id, "CREAT", value, daysAgo(days), "mg/dL");
    await addVitals(patient.id, daysAgo(40), 152, 96);
    await addVitals(patient.id, daysAgo(10), 148, 92);
    return patient;
  };

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","FollowUp","Alert","RiskProfile","RiskAssessment","LabResult","LabReport","Vitals","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const doctor = await makeUser({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const other = await makeUser({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" });
    const reception = await makeUser({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    const student = await makeUser({ fullName: "Stu", email: "s@t.io", role: "STUDENT" });
    Object.assign(ids, { doctor: doctor.id, other: other.id, reception: reception.id });
    for (const [key, user] of [["doctor", doctor], ["other", other], ["reception", reception], ["student", student]]) tokens[key] = await tokenFor(prisma, user.id);
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("access", () => {
    let patient;
    beforeAll(async () => {
      patient = await makePatient({ fullName: "Guarded" });
    });

    const routes = (id) => [
      ["get", `/api/predictive/patients/${id}/trajectories`],
      ["get", `/api/predictive/patients/${id}/care-gaps`],
      ["post", `/api/predictive/patients/${id}/care-gaps/follow-up`],
      ["get", "/api/predictive/cohort/triage"],
    ];

    test("no token is 401", async () => {
      for (const [method, path] of routes(patient.id)) expect((await request[method](path).send({ ruleId: "hba1c-monitoring" })).status).toBe(401);
    });

    test.each(["reception", "student"])("%s is refused with 403", async (who) => {
      for (const [method, path] of routes(patient.id)) expect((await request[method](path).set(auth(who)).send({ ruleId: "hba1c-monitoring" })).status).toBe(403);
    });

    test("another doctor cannot read or create for a patient who is not assigned to them", async () => {
      expect((await get(`/patients/${patient.id}/trajectories`, "other")).status).toBe(403);
      expect((await get(`/patients/${patient.id}/care-gaps`, "other")).status).toBe(403);
      expect((await postGap(patient.id, { ruleId: "hba1c-monitoring" }, "other")).status).toBe(403);
    });

    test("a patient under 18 is refused with 400", async () => {
      const child = await makePatient({ fullName: "Child", dateOfBirth: new Date(Date.now() - 10 * 365 * DAY_MS) });
      expect((await get(`/patients/${child.id}/trajectories`)).status).toBe(400);
      expect((await get(`/patients/${child.id}/care-gaps`)).status).toBe(400);
      expect((await postGap(child.id, { ruleId: "hba1c-monitoring" })).status).toBe(400);
    });

    test("a patient who does not exist is 404 and a bad id is 400", async () => {
      expect((await get("/patients/999999/care-gaps")).status).toBe(404);
      expect((await get("/patients/abc/care-gaps")).status).toBe(400);
    });
  });

  describe("trajectories", () => {
    test("returns measures with statements, thresholds and the caveat", async () => {
      const patient = await seedDiabetic();
      const res = await get(`/patients/${patient.id}/trajectories`);
      expect(res.status).toBe(200);
      expect(res.body.caveat).toMatch(/straight-line extrapolation/);
      const byKey = Object.fromEntries(res.body.measures.map((m) => [m.key, m]));

      expect(byKey.hba1c).toMatchObject({ status: "ok", trend: "rising", adverse: true });
      expect(byKey.hba1c.statement).toMatch(/HbA1c is rising about/);
      expect(byKey.hba1c.series).toHaveLength(5);

      expect(byKey.egfr).toMatchObject({ status: "ok", trend: "falling", adverse: true });
      expect(byKey.egfr.statement).toMatch(/eGFR is falling about .* mL\/min\/1.73 m2 per year/);
      expect(byKey.egfr.thresholds.map((t) => t.value)).toEqual([60, 30, 15]);
    });

    test("a measure with too little data says why and gives no number", async () => {
      const patient = await seedDiabetic();
      const res = await get(`/patients/${patient.id}/trajectories`);
      const bp = res.body.measures.find((m) => m.key === "systolicBp");
      expect(bp).toMatchObject({ status: "insufficient_data", statement: null, fit: null });
      expect(bp.reason).toMatch(/at least 3 results/);
    });

    test("a patient with no results gets insufficient data everywhere, not an error", async () => {
      const patient = await makePatient({ fullName: "Blank" });
      const res = await get(`/patients/${patient.id}/trajectories`);
      expect(res.status).toBe(200);
      expect(res.body.measures.every((m) => m.status === "insufficient_data")).toBe(true);
    });

    test("does not include the patient's name or identifiers", async () => {
      const patient = await seedDiabetic();
      const text = JSON.stringify((await get(`/patients/${patient.id}/trajectories`)).body);
      expect(text).not.toMatch(/Diabetic Trend|cnic/i);
    });
  });

  describe("care gaps", () => {
    test("lists what is overdue, with why, and nothing for a patient with no signal", async () => {
      const patient = await seedDiabetic();
      const res = await get(`/patients/${patient.id}/care-gaps`);
      expect(res.status).toBe(200);
      const byRule = Object.fromEntries(res.body.gaps.map((g) => [g.ruleId, g]));

      expect(byRule["uacr-annual"]).toMatchObject({ status: "overdue", lastDone: null });
      expect(byRule["lipids-annual"].status).toBe("overdue");
      expect(byRule["hba1c-monitoring"].status).toBe("ok");
      expect(byRule["egfr-annual"].status).toBe("ok");
      expect(byRule["bp-uncontrolled"].status).toBe("overdue");
      expect(byRule["bp-uncontrolled"].why).toMatch(/Both are at or above 140\/90/);
      expect(res.body.gaps[0].status).toBe("overdue");

      const none = await makePatient({ fullName: "No signal" });
      expect((await get(`/patients/${none.id}/care-gaps`)).body.gaps).toEqual([]);
    });
  });

  describe("care gap follow-ups", () => {
    test("creates one follow-up per open gap, returns it again on repeat, and a new one after it is closed", async () => {
      const patient = await seedDiabetic();
      const first = await postGap(patient.id, { ruleId: "uacr-annual" });
      expect(first.status).toBe(201);
      expect(first.body.created).toBe(true);

      const again = await postGap(patient.id, { ruleId: "uacr-annual" });
      expect(again.status).toBe(200);
      expect(again.body).toMatchObject({ created: false, followUp: { id: first.body.followUp.id } });

      const rows = await prisma.followUp.findMany({ where: { patientId: patient.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ sourceType: "careGap", sourceId: 2, status: "OPEN", assigneeId: ids.doctor });
      expect(rows[0].task).toMatch(/^Care gap: Urine albumin-to-creatinine ratio/);

      const listed = (await get(`/patients/${patient.id}/care-gaps`)).body.gaps.find((g) => g.ruleId === "uacr-annual");
      expect(listed.openFollowUp.id).toBe(first.body.followUp.id);

      await prisma.followUp.update({ where: { id: first.body.followUp.id }, data: { status: "DONE" } });
      const next = await postGap(patient.id, { ruleId: "uacr-annual" });
      expect(next.status).toBe(201);
      expect(next.body.followUp.id).not.toBe(first.body.followUp.id);
    });

    test("simultaneous requests still create a single follow-up", async () => {
      const patient = await seedDiabetic();
      const results = await Promise.all([1, 2, 3].map(() => postGap(patient.id, { ruleId: "lipids-annual" })));
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      expect(await prisma.followUp.count({ where: { patientId: patient.id, sourceType: "careGap" } })).toBe(1);
    });

    test("different rules for one patient each get their own follow-up", async () => {
      const patient = await seedDiabetic();
      await postGap(patient.id, { ruleId: "uacr-annual" });
      await postGap(patient.id, { ruleId: "lipids-annual" });
      expect(await prisma.followUp.count({ where: { patientId: patient.id } })).toBe(2);
    });

    test("a check that is up to date is refused, and no follow-up is created", async () => {
      const patient = await seedDiabetic();
      const res = await postGap(patient.id, { ruleId: "hba1c-monitoring" });
      expect(res.status).toBe(400);
      expect(res.body.message ?? res.body.error).toMatch(/not currently a care gap/);
      expect(await prisma.followUp.count({ where: { patientId: patient.id } })).toBe(0);
    });

    test.each([
      ["an unknown rule", { ruleId: "made-up" }],
      ["no rule", {}],
      ["a bad date", { ruleId: "uacr-annual", dueDate: "tomorrow" }],
      ["a date in the past", { ruleId: "uacr-annual", dueDate: "2020-01-01" }],
    ])("rejects %s", async (_label, body) => {
      const patient = await seedDiabetic();
      expect((await postGap(patient.id, body)).status).toBe(400);
      expect(await prisma.followUp.count({ where: { patientId: patient.id } })).toBe(0);
    });

    test("accepts a due date and stores it", async () => {
      const patient = await seedDiabetic();
      const dueDate = new Date(Date.now() + 30 * DAY_MS).toISOString().slice(0, 10);
      const res = await postGap(patient.id, { ruleId: "uacr-annual", dueDate });
      expect(res.status).toBe(201);
      expect((await prisma.followUp.findUnique({ where: { id: res.body.followUp.id } })).dueDate.toISOString().slice(0, 10)).toBe(dueDate);
    });

    test("the public follow-up route still refuses the careGap source", async () => {
      const patient = await seedDiabetic();
      const res = await request
        .post("/api/follow-ups")
        .set(auth("doctor"))
        .send({ patientId: patient.id, task: "x task", dueDate: new Date(Date.now() + DAY_MS).toISOString().slice(0, 10), sourceType: "careGap", sourceId: 1 });
      expect([400, 404]).toContain(res.status);
      expect(await prisma.followUp.count({ where: { patientId: patient.id } })).toBe(0);
    });
  });

  describe("cohort triage", () => {
    test("ranks assigned adults by score, explains each score, and leaves out children and other doctors' patients", async () => {
      await prisma.$executeRawUnsafe('TRUNCATE "FollowUp","RiskAssessment","LabResult","LabReport","Vitals","RiskProfile","Patient" RESTART IDENTITY CASCADE');
      const sick = await seedDiabetic();
      const quiet = await makePatient({ fullName: "Quiet" });
      await prisma.riskAssessment.create({ data: { patientId: quiet.id, doctorId: ids.doctor, inputs: "{}", results: "{}", topCategory: "low" } });
      await makePatient({ fullName: "Child", dateOfBirth: new Date(Date.now() - 10 * 365 * DAY_MS) });
      await makePatient({ fullName: "Elsewhere", assignedDoctorId: ids.other });

      const res = await get("/cohort/triage");
      expect(res.status).toBe(200);
      expect(res.body.truncated).toBe(false);
      expect(res.body.scoring.riskPoints.high).toBe(40);
      expect(res.body.patients.map((p) => p.fullName)).toEqual(["Diabetic Trend", "Quiet"]);

      const [first, second] = res.body.patients;
      expect(first.id).toBe(sick.id);
      expect(first.score).toBeGreaterThan(second.score);
      expect(first.latest).toBeNull();
      expect(first.components.find((c) => c.key === "risk").points).toBe(5);
      expect(first.components.map((c) => c.key)).toEqual(expect.arrayContaining(["gap:uacr-annual", "gap:bp-uncontrolled", "trend:egfr", "trend:hba1c"]));
      expect(first.score).toBeCloseTo(first.components.reduce((sum, c) => sum + c.points, 0), 5);
      expect(first.adverseTrends).toEqual(expect.arrayContaining(["eGFR", "HbA1c"]));
      expect(first.overdueGaps).toBeGreaterThan(0);

      expect(second.latest.topCategory).toBe("low");
      expect(second.components).toEqual([{ key: "risk", label: "Latest risk assessment: low", points: 0 }]);
    });
  });
});
