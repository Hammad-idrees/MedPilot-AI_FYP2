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

const pubmedStub = () =>
  jest.fn(async (url) => {
    const body = String(url).includes("esearch")
      ? { esearchresult: { count: "1", idlist: ["555"] } }
      : { result: { uids: ["555"], 555: { uid: "555", title: "Trial", source: "NEJM", pubdate: "2022", authors: [] } } };
    return { ok: true, status: 200, json: async () => body };
  });

describeDb("PubMed literature search (integration)", () => {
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

  test("a doctor gets normalised results and only the search text goes to PubMed", async () => {
    const stub = pubmedStub();
    global.fetch = stub;
    const res = await request.get("/api/literature/search").query({ q: "lisinopril cough", filter: "reviews" }).set(auth("doctor"));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ source: "PubMed", total: 1 });
    expect(res.body.results[0]).toMatchObject({ pmid: "555", url: "https://pubmed.ncbi.nlm.nih.gov/555/" });
    for (const [url] of stub.mock.calls) {
      expect(String(url)).toMatch(/^https:\/\/eutils\.ncbi\.nlm\.nih\.gov\//);
    }
  });

  test("anyone who is not a doctor is refused, and no request leaves the server", async () => {
    const stub = pubmedStub();
    global.fetch = stub;
    for (const who of ["reception", "student"]) {
      const res = await request.get("/api/literature/search").query({ q: "lisinopril cough" }).set(auth(who));
      expect(res.status).toBe(403);
    }
    const anonymous = await request.get("/api/literature/search").query({ q: "lisinopril cough" });
    expect(anonymous.status).toBe(401);
    expect(stub).not.toHaveBeenCalled();
  });

  test.each([
    [{}, "missing query"],
    [{ q: "ab" }, "too short"],
    [{ q: "a".repeat(201) }, "too long"],
    [{ q: "sepsis fluids", filter: "x] OR [all" }, "unknown filter"],
    [{ q: "sepsis fluids", limit: "500" }, "limit too large"],
  ])("rejects %p (%s) with 400", async (params) => {
    global.fetch = pubmedStub();
    const res = await request.get("/api/literature/search").query(params).set(auth("doctor"));
    expect(res.status).toBe(400);
  });

  test("a PubMed outage is reported as 502 rather than an empty result", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const res = await request.get("/api/literature/search").query({ q: "outage check one" }).set(auth("doctor"));
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/PubMed/);
  });

  test("the audit log records the call without the search text", async () => {
    global.fetch = pubmedStub();
    await request.get("/api/literature/search").query({ q: "confidential search words" }).set(auth("doctor"));
    const rows = await prisma.auditLog.findMany({ where: { route: { contains: "literature" } } });
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain("confidential");
  });
});
