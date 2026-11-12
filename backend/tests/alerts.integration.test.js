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
  delete process.env.RISK_ENGINE_URL; // risk assessment falls back to guidelines
}

const { tokenFor } = require("./helpers/session");

describeDb("alerts and follow-ups (integration)", () => {
  let request;
  let prisma;
  let alertService;
  let followUpService;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const day = (offset) => new Date(Date.now() + offset * 86400000).toISOString().slice(0, 10);

  const labs = (who, results, patientId = ids.patient) =>
    request.post("/api/clinical-data/labs").set(auth(who)).send({ patientId, results });
  const myAlerts = async (who = "doctor", query = "") => (await request.get(`/api/doctor/alerts${query}`).set(auth(who))).body;
  const makePatient = (data) =>
    prisma.patient.create({
      data: {
        dateOfBirth: new Date("1975-03-10"),
        gender: "MALE",
        bloodGroup: "A+",
        phoneNumber: "0300-0000000",
        createdByReceptionistId: ids.reception,
        ...data,
      },
    });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    alertService = require("../services/alertService");
    followUpService = require("../services/followUpService");
    const { seedReferenceRanges } = require("../database/seedReferenceRanges");

    await prisma.$executeRawUnsafe(
      'TRUNCATE "Alert","FollowUp","AuditLog","Session","RiskAssessment","PrescriptionRecord","LabResult","LabReport","Vitals","Visit","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    await seedReferenceRanges();

    const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });
    const users = {
      doctor: await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" }),
      otherDoctor: await mk({ fullName: "Dr B", email: "b@t.io", role: "DOCTOR" }),
      reception: await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" }),
    };
    Object.assign(ids, { doctor: users.doctor.id, otherDoctor: users.otherDoctor.id, reception: users.reception.id });
    for (const [key, user] of Object.entries(users)) tokens[key] = await tokenFor(prisma, user.id);

    ids.patient = (await makePatient({ fullName: "Alert Patient", cnic: "11111-1111111-1", assignedDoctorId: ids.doctor })).id;
    ids.stranger = (await makePatient({ fullName: "Other Doctors Patient", cnic: "22222-2222222-2", assignedDoctorId: ids.otherDoctor })).id;
    ids.unassigned = (await makePatient({ fullName: "Unassigned Patient", cnic: "33333-3333333-3" })).id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("critical lab values", () => {
    test("a normal or merely abnormal result raises nothing", async () => {
      await labs("reception", [{ testCode: "K", value: 4.2 }]);
      await labs("reception", [{ testCode: "K", value: 5.4 }]); // high, not critical
      expect((await myAlerts()).alerts).toEqual([]);
    });

    test("a critical potassium creates exactly one alert for the assigned doctor", async () => {
      const res = await labs("reception", [{ testCode: "K", value: 6.8 }]);
      expect(res.status).toBe(201);

      const body = await myAlerts();
      expect(body.alerts).toHaveLength(1);
      expect(body.unreadCount).toBe(1);
      expect(body.alerts[0]).toMatchObject({
        type: "CRITICAL_LAB",
        severity: "CRITICAL",
        patientId: ids.patient,
        occurrences: 1,
        acknowledgedAt: null,
        patient: { fullName: "Alert Patient" },
      });
      expect(body.alerts[0].message).toBe("Critically high Potassium: 6.8 mmol/L");
      ids.potassiumAlert = body.alerts[0].id;
    });

    test("the message is encrypted at rest and the key does not name the test", async () => {
      const [raw] = await prisma.basePrisma.$queryRaw`SELECT message, "dedupeKey" FROM "Alert" WHERE id = ${ids.potassiumAlert}`;
      expect(raw.message).toMatch(/^enc:/);
      expect(JSON.stringify(raw)).not.toMatch(/Potassium|"K"/);
      expect(raw.dedupeKey).toMatch(/^[0-9a-f]{24}$/);
    });

    test("entering the same critical value again folds into the same alert", async () => {
      await labs("reception", [{ testCode: "K", value: 7.1 }]);
      const body = await myAlerts();
      expect(body.alerts).toHaveLength(1);
      expect(body.alerts[0]).toMatchObject({ occurrences: 2, message: "Critically high Potassium: 7.1 mmol/L" });
      expect(body.unreadCount).toBe(1);
    });

    test("a different critical test is a separate alert, and low is worded as low", async () => {
      await labs("reception", [{ testCode: "NA", value: 110 }]);
      const body = await myAlerts();
      expect(body.alerts).toHaveLength(2);
      expect(body.alerts.find((a) => a.message.includes("Sodium")).message).toMatch(/^Critically low Sodium: 110/);
    });

    test("once acknowledged, a new critical value is news again", async () => {
      const ack = await request.post(`/api/doctor/alerts/${ids.potassiumAlert}/acknowledge`).set(auth("doctor"));
      expect(ack.status).toBe(200);
      expect(ack.body.alert.acknowledgedAt).not.toBeNull();
      expect((await myAlerts()).unreadCount).toBe(1); // sodium still unread

      await labs("reception", [{ testCode: "K", value: 6.9 }]);
      const body = await myAlerts();
      expect(body.alerts.filter((a) => a.message.includes("Potassium"))).toHaveLength(2);
      expect(body.unreadCount).toBe(2);
    });

    test("unacknowledged alerts are listed first, most severe first", async () => {
      const { alerts } = await myAlerts();
      const flags = alerts.map((a) => Boolean(a.acknowledgedAt));
      expect(flags).toEqual([...flags].sort((a, b) => Number(a) - Number(b)));
    });
  });

  describe("access", () => {
    test("only the addressed doctor can see or act on an alert", async () => {
      expect((await myAlerts("otherDoctor")).alerts).toEqual([]);
      const ack = await request.post(`/api/doctor/alerts/${ids.potassiumAlert}/acknowledge`).set(auth("otherDoctor"));
      const resolve = await request.post(`/api/doctor/alerts/${ids.potassiumAlert}/resolve`).set(auth("otherDoctor"));
      expect([ack.status, resolve.status]).toEqual([404, 404]);
    });

    test("receptionists and anonymous callers are refused", async () => {
      expect((await request.get("/api/doctor/alerts").set(auth("reception"))).status).toBe(403);
      expect((await request.get("/api/doctor/alerts")).status).toBe(401);
      expect((await request.get("/api/doctor/follow-ups").set(auth("reception"))).status).toBe(403);
    });

    test("validates ids and filters", async () => {
      expect((await request.post("/api/doctor/alerts/abc/acknowledge").set(auth("doctor"))).status).toBe(400);
      expect((await request.get("/api/doctor/alerts?status=everything").set(auth("doctor"))).status).toBe(400);
      expect((await request.post("/api/doctor/alerts/99999/acknowledge").set(auth("doctor"))).status).toBe(404);
    });

    test("reading and acknowledging alerts is audited", async () => {
      let rows = [];
      for (let i = 0; i < 50 && rows.length === 0; i += 1) {
        rows = await prisma.auditLog.findMany({ where: { route: "/api/doctor/alerts/:id/acknowledge", action: "WRITE", userId: ids.doctor } });
        if (rows.length === 0) await new Promise((r) => setTimeout(r, 40));
      }
      expect(rows.length).toBeGreaterThanOrEqual(1);
    });
  });

  describe("resolving", () => {
    test("resolve closes an alert, acknowledging it on the way, and hides it from the open list", async () => {
      const before = await myAlerts();
      const sodium = before.alerts.find((a) => a.message.includes("Sodium"));
      const res = await request.post(`/api/doctor/alerts/${sodium.id}/resolve`).set(auth("doctor"));
      expect(res.body.alert).toMatchObject({ resolvedAt: expect.any(String), acknowledgedAt: expect.any(String) });
      const after = await myAlerts();
      expect(after.alerts.find((a) => a.id === sodium.id)).toBeUndefined();
      expect((await myAlerts("doctor", "?status=all")).alerts.find((a) => a.id === sodium.id)).toBeDefined();
    });
  });

  describe("unassigned and reassigned patients", () => {
    test("an alert for an unassigned patient waits, then follows the patient to the doctor assigned", async () => {
      await labs("reception", [{ testCode: "K", value: 6.8 }], ids.unassigned);
      const waiting = await prisma.alert.findFirst({ where: { patientId: ids.unassigned } });
      expect(waiting.recipientId).toBeNull();

      const assign = await request.put(`/api/patients/${ids.unassigned}/assign`).set(auth("reception")).send({ doctorId: ids.otherDoctor });
      expect(assign.status).toBe(200);
      const body = await myAlerts("otherDoctor");
      expect(body.alerts.map((a) => a.patientId)).toContain(ids.unassigned);
    });

    test("reassigning moves open alerts; removing the assignment parks them", async () => {
      await request.put(`/api/patients/${ids.unassigned}/assign`).set(auth("reception")).send({ doctorId: ids.doctor });
      expect((await myAlerts("doctor")).alerts.map((a) => a.patientId)).toContain(ids.unassigned);
      expect((await myAlerts("otherDoctor")).alerts.map((a) => a.patientId)).not.toContain(ids.unassigned);

      await request.delete(`/api/patients/${ids.unassigned}/assign`).set(auth("reception"));
      expect((await myAlerts("doctor")).alerts.map((a) => a.patientId)).not.toContain(ids.unassigned);
    });
  });

  describe("other triggers", () => {
    test("saving a prescription despite a critical interaction raises a drug-conflict alert", async () => {
      const drugs = [
        { drugName: "Warfarin", dose: "5 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing" },
        { drugName: "Aspirin", dose: "75 mg", route: "Oral", frequency: "Once daily", duration: "Long-term / Ongoing" },
      ];
      const res = await request
        .post("/api/patient-records/prescription")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, drugs, overrides: { "interaction:warfarin+aspirin": "Benefit outweighs risk; INR monitored weekly" } });
      expect(res.status).toBe(201);

      const alert = (await myAlerts()).alerts.find((a) => a.type === "DRUG_CONFLICT");
      expect(alert).toMatchObject({ severity: "WARNING", patientId: ids.patient });
      expect(alert.message).toMatch(/critical safety flag/);

      // saving it again does not add a second alert
      await request
        .post("/api/patient-records/prescription")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, drugs, overrides: { "interaction:warfarin+aspirin": "Benefit outweighs risk; INR monitored weekly" } });
      expect((await myAlerts()).alerts.filter((a) => a.type === "DRUG_CONFLICT")).toHaveLength(1);
    });

    test("a clean prescription raises nothing", async () => {
      const before = (await myAlerts()).alerts.length;
      await request
        .post("/api/patient-records/prescription")
        .set(auth("doctor"))
        .send({ patientId: ids.patient, drugs: [{ drugName: "Paracetamol", dose: "500 mg", frequency: "Every 8h" }] });
      expect((await myAlerts()).alerts.length).toBe(before);
    });

    test("a high-risk assessment raises a warning per high condition", async () => {
      await request.post("/api/clinical-data/vitals").set(auth("doctor")).send({ patientId: ids.patient, systolicBp: 190, diastolicBp: 120 });
      const res = await request.post(`/api/predictive/patients/${ids.patient}/assess`).set(auth("doctor")).send({});
      expect(res.status).toBe(201);

      const risk = (await myAlerts()).alerts.filter((a) => a.type === "HIGH_RISK");
      expect(risk.length).toBeGreaterThanOrEqual(1);
      expect(risk.every((a) => a.severity === "WARNING")).toBe(true);
      expect(risk.some((a) => /hypertension/i.test(a.message))).toBe(true);

      await request.post(`/api/predictive/patients/${ids.patient}/assess`).set(auth("doctor")).send({});
      expect((await myAlerts()).alerts.filter((a) => a.type === "HIGH_RISK")).toHaveLength(risk.length);
    });
  });

  describe("alert service rules", () => {
    test("concurrent identical raises create one alert", async () => {
      const patient = await makePatient({ fullName: "Race Patient", cnic: "44444-4444444-4", assignedDoctorId: ids.doctor });
      const raise = () =>
        alertService.raise({ type: "CRITICAL_LAB", severity: "CRITICAL", patientId: patient.id, dedupeKey: "K", message: "x" });
      await Promise.all(Array.from({ length: 6 }, raise));
      const rows = await prisma.alert.findMany({ where: { patientId: patient.id } });
      expect(rows).toHaveLength(1);
      expect(rows[0].occurrences).toBe(6);
    });

    test("a repeat can raise the severity but never lower it", async () => {
      const patient = await makePatient({ fullName: "Severity Patient", cnic: "55555-5555555-5", assignedDoctorId: ids.doctor });
      const base = { type: "HIGH_RISK", patientId: patient.id, dedupeKey: "k", message: "m" };
      await alertService.raise({ ...base, severity: "WARNING" });
      await alertService.raise({ ...base, severity: "CRITICAL" });
      await alertService.raise({ ...base, severity: "INFO" });
      expect((await prisma.alert.findFirst({ where: { patientId: patient.id } })).severity).toBe("CRITICAL");
    });

    test("a patient at the open-alert limit gets no more non-critical alerts, but still critical ones", async () => {
      const patient = await makePatient({ fullName: "Noisy Patient", cnic: "66666-6666666-6", assignedDoctorId: ids.doctor });
      for (let i = 0; i < alertService.MAX_OPEN_PER_PATIENT; i += 1) {
        await alertService.raise({ type: "HIGH_RISK", severity: "WARNING", patientId: patient.id, dedupeKey: `c${i}`, message: "m" });
      }
      expect(await alertService.raise({ type: "HIGH_RISK", severity: "WARNING", patientId: patient.id, dedupeKey: "extra", message: "m" })).toBeNull();
      const critical = await alertService.raise({ type: "CRITICAL_LAB", severity: "CRITICAL", patientId: patient.id, dedupeKey: "K", message: "m" });
      expect(critical.created).toBe(true);
    });

    test("raising never throws, even for a patient that does not exist", async () => {
      await expect(alertService.raise({ type: "HIGH_RISK", severity: "INFO", patientId: 999999, dedupeKey: "k", message: "m" })).resolves.toBeNull();
    });

    test("a failing alert does not undo the lab report that caused it", async () => {
      const spy = jest.spyOn(prisma.alert, "create").mockRejectedValue(new Error("db down"));
      const res = await labs("reception", [{ testCode: "GLU_F", value: 20 }]);
      spy.mockRestore();
      expect(res.status).toBe(201);
    });
  });

  describe("review fixes", () => {
    test("an old unread critical alert is not pushed out of the list by newer acknowledged ones", async () => {
      const patient = await makePatient({ fullName: "Busy Patient", cnic: "77777-7777777-7", assignedDoctorId: ids.doctor });
      const old = await prisma.alert.create({
        data: { type: "CRITICAL_LAB", severity: "CRITICAL", patientId: patient.id, recipientId: ids.doctor, dedupeKey: "old", message: "Old critical", lastRaisedAt: new Date(Date.now() - 30 * 86400000) },
      });
      await prisma.alert.createMany({
        data: Array.from({ length: 105 }, (_, i) => ({
          type: "HIGH_RISK", severity: "INFO", patientId: patient.id, recipientId: ids.doctor, dedupeKey: `n${i}`, message: "Newer, acknowledged", acknowledgedAt: new Date(),
        })),
      });
      try {
        const body = await myAlerts("doctor", "?limit=100");
        // the 105 newer acknowledged alerts fill the rest of the page; the old unread critical one is still on it
        expect(body.alerts.some((a) => a.id === old.id)).toBe(true);
        expect(body.alerts.findIndex((a) => a.id === old.id)).toBeLessThan(body.alerts.findIndex((a) => a.acknowledgedAt));
        expect(body.alerts).toHaveLength(100);
        expect(body.truncated).toBe(true);
      } finally {
        await prisma.alert.deleteMany({ where: { patientId: patient.id } });
      }
    });

    test("alerts are listed unacknowledged first, then critical before warning", async () => {
      const patient = await makePatient({ fullName: "Order Patient", cnic: "88888-8888888-8", assignedDoctorId: ids.doctor });
      const mk = (severity, dedupeKey, extra = {}) =>
        prisma.alert.create({ data: { type: "HIGH_RISK", severity, patientId: patient.id, recipientId: ids.doctor, dedupeKey, message: dedupeKey, ...extra } });
      await mk("WARNING", "warn-new");
      await mk("CRITICAL", "crit-acked", { acknowledgedAt: new Date() });
      await mk("CRITICAL", "crit-new");
      const mine = (await myAlerts()).alerts.filter((a) => a.patientId === patient.id).map((a) => a.message);
      expect(mine).toEqual(["crit-new", "warn-new", "crit-acked"]);
      await prisma.alert.deleteMany({ where: { patientId: patient.id } });
    });

    test("a repeat with a milder severity keeps the more severe message", async () => {
      const patient = await makePatient({ fullName: "Message Patient", cnic: "99999-9999999-9", assignedDoctorId: ids.doctor });
      const base = { type: "HIGH_RISK", patientId: patient.id, dedupeKey: "k" };
      await alertService.raise({ ...base, severity: "CRITICAL", message: "critical text" });
      await alertService.raise({ ...base, severity: "INFO", message: "mild text" });
      const row = (await prisma.alert.findMany({ where: { patientId: patient.id } }))[0];
      expect(row).toMatchObject({ severity: "CRITICAL", message: "critical text", occurrences: 2 });
    });

    test("a repeat arriving just after an acknowledgement raises a new alert instead of vanishing", async () => {
      const patient = await makePatient({ fullName: "Ack Race Patient", cnic: "10101-1010101-1", assignedDoctorId: ids.doctor });
      const base = { type: "CRITICAL_LAB", severity: "CRITICAL", patientId: patient.id, dedupeKey: "K", message: "m" };
      const first = await alertService.raise(base);
      await prisma.alert.update({ where: { id: first.alert.id }, data: { acknowledgedAt: new Date() } });
      const second = await alertService.raise(base);
      expect(second.created).toBe(true);
      expect(await prisma.alert.count({ where: { patientId: patient.id } })).toBe(2);
    });

    test("the lab response says when a critical alert could not be raised, or has no doctor to go to", async () => {
      const spy = jest.spyOn(prisma.alert, "create").mockRejectedValue(new Error("db down"));
      const failed = await labs("reception", [{ testCode: "K", value: 7.5 }], ids.stranger);
      spy.mockRestore();
      expect(failed.status).toBe(201);
      expect(failed.body.report.alerts).toEqual({ critical: 1, failed: 1, awaitingDoctor: 0 });

      const unassigned = await labs("reception", [{ testCode: "NA", value: 105 }], ids.unassigned);
      expect(unassigned.body.report.alerts).toEqual({ critical: 1, failed: 0, awaitingDoctor: 1 });

      const fine = await labs("reception", [{ testCode: "K", value: 6.9 }], ids.stranger);
      expect(fine.body.report.alerts).toEqual({ critical: 1, failed: 0, awaitingDoctor: 0 });
      const normal = await labs("reception", [{ testCode: "K", value: 4.1 }], ids.stranger);
      expect(normal.body.report.alerts).toEqual({ critical: 0, failed: 0, awaitingDoctor: 0 });
    });

    test("a patient moved to another doctor takes their follow-ups and alerts along; the old doctor loses sight of them", async () => {
      const patient = await makePatient({ fullName: "Moving Patient", cnic: "12121-2121212-1", assignedDoctorId: ids.doctor });
      const created = await request.post("/api/doctor/follow-ups").set(auth("doctor")).send({ patientId: patient.id, task: "Recheck in a week", dueDate: day(7) });
      await labs("reception", [{ testCode: "K", value: 7.0 }], patient.id);
      expect((await myAlerts("doctor")).alerts.some((a) => a.patientId === patient.id)).toBe(true);

      await request.put(`/api/patients/${patient.id}/assign`).set(auth("reception")).send({ doctorId: ids.otherDoctor });

      const oldList = (await request.get("/api/doctor/follow-ups?status=ALL").set(auth("doctor"))).body.followUps;
      expect(oldList.some((f) => f.patientId === patient.id)).toBe(false);
      expect((await myAlerts("doctor", "?status=all")).alerts.some((a) => a.patientId === patient.id)).toBe(false);
      expect((await request.post(`/api/doctor/follow-ups/${created.body.followUp.id}/complete`).set(auth("doctor"))).status).toBe(404);

      const newList = (await request.get("/api/doctor/follow-ups").set(auth("otherDoctor"))).body.followUps;
      expect(newList.map((f) => f.id)).toContain(created.body.followUp.id);
      expect((await myAlerts("otherDoctor")).alerts.some((a) => a.patientId === patient.id)).toBe(true);
      expect((await request.post(`/api/doctor/follow-ups/${created.body.followUp.id}/complete`).set(auth("otherDoctor"))).status).toBe(200);
    });

    test("an overdue follow-up alerts the patient's current doctor, not the one who created it", async () => {
      const patient = await makePatient({ fullName: "Overdue Mover", cnic: "13131-3131313-1", assignedDoctorId: ids.otherDoctor });
      await prisma.followUp.create({ data: { patientId: patient.id, createdById: ids.doctor, assigneeId: ids.doctor, task: "Stale task", dueDate: new Date(Date.now() - 2 * 86400000) } });
      await followUpService.raiseOverdueFollowUps();
      const alert = await prisma.alert.findFirst({ where: { patientId: patient.id, type: "FOLLOW_UP_DUE" } });
      expect(alert.recipientId).toBe(ids.otherDoctor);
    });

    test("the overdue job marks follow-ups it has handled and never rescans them", async () => {
      const patient = await makePatient({ fullName: "Marked Patient", cnic: "14141-4141414-1", assignedDoctorId: ids.doctor });
      const f = await prisma.followUp.create({ data: { patientId: patient.id, createdById: ids.doctor, assigneeId: ids.doctor, task: "Marked task", dueDate: new Date(Date.now() - 4 * 86400000) } });
      await followUpService.raiseOverdueFollowUps();
      expect((await prisma.followUp.findUnique({ where: { id: f.id } })).overdueAlertedAt).not.toBeNull();
      const spy = jest.spyOn(alertService, "raise");
      await followUpService.raiseOverdueFollowUps();
      expect(spy.mock.calls.filter(([a]) => a.patientId === patient.id)).toHaveLength(0);
      spy.mockRestore();
    });

    test("repeated query parameters are rejected instead of reaching the database", async () => {
      expect((await request.get("/api/doctor/alerts?status=open&status=all").set(auth("doctor"))).status).toBe(400);
      expect((await request.get("/api/doctor/follow-ups?status=OPEN&status=DONE").set(auth("doctor"))).status).toBe(400);
    });

    test("creating a follow-up from an alert and acknowledging it happen together", async () => {
      const patient = await makePatient({ fullName: "Atomic Patient", cnic: "15151-5151515-1", assignedDoctorId: ids.doctor });
      const raised = await alertService.raise({ type: "CRITICAL_LAB", severity: "CRITICAL", patientId: patient.id, dedupeKey: "K", message: "m" });
      const spy = jest.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("db down"));
      const res = await request.post("/api/doctor/follow-ups").set(auth("doctor")).send({ patientId: patient.id, task: "Follow it up", dueDate: day(3), sourceType: "alert", sourceId: raised.alert.id });
      spy.mockRestore();
      expect(res.status).toBe(500);
      expect(await prisma.followUp.count({ where: { patientId: patient.id } })).toBe(0);
      expect((await prisma.alert.findUnique({ where: { id: raised.alert.id } })).acknowledgedAt).toBeNull();
    });
  });

  describe("follow-ups", () => {
    const create = (body, who = "doctor") =>
      request.post("/api/doctor/follow-ups").set(auth(who)).send({ patientId: ids.patient, task: "Repeat potassium in 48h", dueDate: day(2), ...body });

    test("a doctor creates a follow-up for their patient, and it is stored encrypted", async () => {
      const res = await create();
      expect(res.status).toBe(201);
      expect(res.body.followUp).toMatchObject({ status: "OPEN", assigneeId: ids.doctor, task: "Repeat potassium in 48h" });
      const [raw] = await prisma.basePrisma.$queryRaw`SELECT task FROM "FollowUp" WHERE id = ${res.body.followUp.id}`;
      expect(raw.task).toMatch(/^enc:/);
    });

    test("validates the task, the due date and the source", async () => {
      const bad = [
        { task: "x" },
        { task: "y".repeat(501) },
        { dueDate: day(-1) },
        { dueDate: "soon" },
        { dueDate: day(900) },
        { patientId: "abc" },
        { sourceType: "nonsense", sourceId: 1 },
        { sourceType: "risk" },
      ];
      for (const override of bad) {
        expect((await create(override)).status).toBe(400);
      }
    });

    test("only for your own patients", async () => {
      expect((await create({ patientId: ids.stranger })).status).toBe(403);
      expect((await create({ patientId: 999999 })).status).toBe(404);
    });

    test("creating one from an alert acknowledges that alert", async () => {
      const fresh = await labs("reception", [{ testCode: "CA", value: 14 }]);
      expect(fresh.status).toBe(201);
      const alert = (await myAlerts()).alerts.find((a) => a.message.includes("Calcium") && !a.acknowledgedAt);
      expect(alert).toBeDefined();

      const res = await create({ task: "Review calcium and PTH", sourceType: "alert", sourceId: alert.id });
      expect(res.status).toBe(201);
      expect(res.body.followUp).toMatchObject({ sourceType: "alert", sourceId: alert.id });
      const after = (await myAlerts("doctor", "?status=all")).alerts.find((a) => a.id === alert.id);
      expect(after.acknowledgedAt).not.toBeNull();
    });

    test("an alert that is not yours, or is for another patient, cannot be the source", async () => {
      const mine = (await myAlerts()).alerts[0];
      expect((await create({ sourceType: "alert", sourceId: 99999 })).status).toBe(404);
      expect((await create({ patientId: ids.stranger, sourceType: "alert", sourceId: mine.id }, "otherDoctor")).status).toBe(404);
    });

    test("lists the signed-in doctor's follow-ups only, flagging overdue ones", async () => {
      await prisma.followUp.create({ data: { patientId: ids.patient, createdById: ids.doctor, assigneeId: ids.doctor, task: "Old task", dueDate: new Date(Date.now() - 3 * 86400000) } });
      const list = (await request.get("/api/doctor/follow-ups").set(auth("doctor"))).body.followUps;
      expect(list.length).toBeGreaterThanOrEqual(2);
      expect(list.find((f) => f.task === "Old task").overdue).toBe(true);
      expect(list.find((f) => f.task === "Repeat potassium in 48h").overdue).toBe(false);
      expect(list.every((f) => f.assigneeId === ids.doctor)).toBe(true);
      expect(list.find((f) => f.task === "Old task").patient.fullName).toBe("Alert Patient");
      expect((await request.get("/api/doctor/follow-ups").set(auth("otherDoctor"))).body.followUps).toEqual([]);
    });

    test("an overdue follow-up raises one alert, only once, and completing it resolves the alert", async () => {
      const first = await followUpService.raiseOverdueFollowUps();
      expect(first).toBe(1);
      expect(await followUpService.raiseOverdueFollowUps()).toBe(0);

      const alert = (await myAlerts()).alerts.find((a) => a.type === "FOLLOW_UP_DUE");
      expect(alert).toMatchObject({ severity: "WARNING" });
      expect(alert.message).toMatch(/^Follow-up overdue by 3 days: Old task/);

      // acknowledging and leaving the task open does not make it nag again
      await request.post(`/api/doctor/alerts/${alert.id}/acknowledge`).set(auth("doctor"));
      expect(await followUpService.raiseOverdueFollowUps()).toBe(0);

      const old = (await prisma.followUp.findMany()).find((f) => f.task === "Old task");
      const done = await request.post(`/api/doctor/follow-ups/${old.id}/complete`).set(auth("doctor"));
      expect(done.body.followUp).toMatchObject({ status: "DONE", completedAt: expect.any(String) });
      expect((await myAlerts()).alerts.find((a) => a.id === alert.id)).toBeUndefined();
    });

    test("completed and cancelled follow-ups are not overdue and not alerted", async () => {
      const f = await prisma.followUp.create({ data: { patientId: ids.patient, createdById: ids.doctor, assigneeId: ids.doctor, task: "Cancelled task", dueDate: new Date(Date.now() - 5 * 86400000) } });
      const res = await request.post(`/api/doctor/follow-ups/${f.id}/cancel`).set(auth("doctor"));
      expect(res.body.followUp.status).toBe("CANCELLED");
      expect(await followUpService.raiseOverdueFollowUps()).toBe(0);
      const all = (await request.get("/api/doctor/follow-ups?status=ALL").set(auth("doctor"))).body.followUps;
      expect(all.find((x) => x.id === f.id).overdue).toBe(false);
    });

    test("another doctor cannot complete or cancel yours", async () => {
      const f = (await prisma.followUp.findMany()).find((x) => x.task === "Repeat potassium in 48h");
      expect((await request.post(`/api/doctor/follow-ups/${f.id}/complete`).set(auth("otherDoctor"))).status).toBe(404);
      expect((await request.post(`/api/doctor/follow-ups/${f.id}/cancel`).set(auth("otherDoctor"))).status).toBe(404);
    });
  });
});
