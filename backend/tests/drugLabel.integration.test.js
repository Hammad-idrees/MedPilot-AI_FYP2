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

const body = () => ({
  results: [{ effective_time: "20240315", drug_interactions: ["Warfarin: monitor INR."], openfda: { generic_name: ["IVERMECTIN"], spl_set_id: ["0a1b2c3d-1111-2222-3333-444455556666"] } }],
});

describeDb("FDA drug label lookup (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const realFetch = global.fetch;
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

  afterEach(() => {
    global.fetch = realFetch;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("a doctor gets the label, and only the drug name goes to openFDA", async () => {
    const stub = jest.fn(async () => ({ ok: true, status: 200, json: async () => body() }));
    global.fetch = stub;
    const res = await request.get("/api/medication-safety/label").query({ drug: "Ivermectin" }).set(auth("doctor"));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ found: true, drug: "Ivermectin", source: "openFDA drug label" });
    expect(res.body.sections[0]).toMatchObject({ key: "drug_interactions", text: "Warfarin: monitor INR." });
    expect(res.body.disclaimer).toBeTruthy();
    for (const [url] of stub.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/api\.fda\.gov\/drug\/label\.json\?/);
      expect(String(url)).not.toMatch(/doctor|@t\.io|patient/i);
    }
  });

  test("anyone who is not a doctor is refused, and nothing leaves the server", async () => {
    const stub = jest.fn();
    global.fetch = stub;
    for (const who of ["reception", "student"]) {
      expect((await request.get("/api/medication-safety/label").query({ drug: "Ivermectin" }).set(auth(who))).status).toBe(403);
    }
    expect((await request.get("/api/medication-safety/label").query({ drug: "Ivermectin" })).status).toBe(401);
    expect(stub).not.toHaveBeenCalled();
  });

  test("a missing, short, long or odd name is a 400 and nothing is sent", async () => {
    const stub = jest.fn();
    global.fetch = stub;
    for (const drug of [undefined, "", "a", "x".repeat(61), 'x" OR 1=1', "a;b"]) {
      const res = await request.get("/api/medication-safety/label").query(drug === undefined ? {} : { drug }).set(auth("doctor"));
      expect(res.status).toBe(400);
    }
    expect(stub).not.toHaveBeenCalled();
  });

  test("an unreachable FDA service is a 502 with a plain message", async () => {
    global.fetch = jest.fn(async () => {
      throw new TypeError("fetch failed");
    });
    const res = await request.get("/api/medication-safety/label").query({ drug: "Neverlookedup" }).set(auth("doctor"));
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/could not be reached/);
    expect(JSON.stringify(res.body)).not.toMatch(/fetch failed/);
  });

  test("the audit log records the route, not the drug that was looked up", async () => {
    global.fetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => body() }));
    await request.get("/api/medication-safety/label").query({ drug: "Secretdrugname" }).set(auth("doctor"));
    await new Promise((resolve) => setTimeout(resolve, 200));
    const rows = await prisma.auditLog.findMany({ orderBy: { id: "desc" }, take: 5 });
    expect(JSON.stringify(rows)).not.toMatch(/Secretdrugname/i);
    expect(rows.some((row) => /medication-safety\/label/.test(JSON.stringify(row)))).toBe(true);
  });
});
