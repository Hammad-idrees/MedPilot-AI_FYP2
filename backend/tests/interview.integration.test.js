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

describeDb("guided clinical interview routes (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const makeUser = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "AuditLog","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    for (const [key, role] of [["doctor", "DOCTOR"], ["reception", "RECEPTIONIST"], ["student", "STUDENT"]]) {
      const user = await makeUser({ fullName: key, email: `${key}@t.io`, role });
      tokens[key] = await tokenFor(prisma, user.id);
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("a doctor lists the interviews and opens one without the red-flag rules", async () => {
    const list = await request.get("/api/decision-support/interviews").set(auth("doctor"));
    expect(list.status).toBe(200);
    expect(list.body.interviews.map((i) => i.id)).toContain("chest-pain");

    const one = await request.get("/api/decision-support/interviews/chest-pain").set(auth("doctor"));
    expect(one.status).toBe(200);
    expect(one.body.interview.questions.length).toBeGreaterThan(5);
    expect(one.body.interview.reviewStatus.reviewed).toBe(false);
    expect(JSON.stringify(one.body)).not.toContain("redFlags");
  });

  test("summarising returns the form fields and ranked red flags", async () => {
    const res = await request
      .post("/api/decision-support/interviews/chest-pain/summary")
      .set(auth("doctor"))
      .send({ answers: { duration: 1, character: "pressure", radiation: ["arm"], associated: ["sweating"] } });

    expect(res.status).toBe(200);
    expect(res.body.summary).toMatchObject({
      chiefComplaint: "Chest pain for 1 hour",
      symptomsText: "central chest pressure or tightness, pain radiating to the arm, diaphoresis",
      hasEmergency: true,
    });
    expect(res.body.summary.redFlags[0]).toMatchObject({ id: "acs", level: "emergency" });
  });

  test.each([
    [{ answers: { character: "nonsense" } }, "unknown option"],
    [{ answers: { nope: "yes" } }, "unknown question"],
    [{ answers: ["yes"] }, "answers as a list"],
    [{}, "no answers key"],
    [{ answers: { duration: 99999 } }, "number out of range"],
  ])("rejects %p (%s) with 400", async (body) => {
    const res = await request.post("/api/decision-support/interviews/chest-pain/summary").set(auth("doctor")).send(body);
    expect(res.status).toBe(400);
  });

  test("an unknown interview is rejected", async () => {
    expect((await request.get("/api/decision-support/interviews/nope").set(auth("doctor"))).status).toBe(400);
    expect((await request.post("/api/decision-support/interviews/nope/summary").set(auth("doctor")).send({ answers: {} })).status).toBe(400);
  });

  test("only doctors may use the interview", async () => {
    for (const who of ["reception", "student"]) {
      expect((await request.get("/api/decision-support/interviews").set(auth(who))).status).toBe(403);
      expect((await request.post("/api/decision-support/interviews/fever/summary").set(auth(who)).send({ answers: {} })).status).toBe(403);
    }
    expect((await request.get("/api/decision-support/interviews")).status).toBe(401);
  });

  test("the audit log never holds the answers", async () => {
    await request
      .post("/api/decision-support/interviews/fever/summary")
      .set(auth("doctor"))
      .send({ answers: { rigors: "yes", travel: "yes" } });
    const rows = await prisma.auditLog.findMany({ where: { route: { contains: "interviews" } } });
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toMatch(/rigors|malaria/i);
  });
});
