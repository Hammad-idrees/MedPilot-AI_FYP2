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
  process.env.MAX_FAILED_LOGINS = "3";
}

describeDb("auth hardening, sessions and audit log (integration)", () => {
  let request;
  let prisma;
  let bcrypt;
  const PASSWORD = "Correct-horse-1";
  const ids = {};

  const login = (email, password = PASSWORD) => request.post("/api/auth/login").send({ email, password });
  const bearer = (token) => ({ Authorization: `Bearer ${token}` });

  // audit rows are written after the response is sent, so poll briefly
  const waitForAudit = async (where, { count = 1 } = {}) => {
    for (let i = 0; i < 50; i += 1) {
      const rows = await prisma.auditLog.findMany({ where, orderBy: { id: "asc" } });
      if (rows.length >= count) return rows;
      await new Promise((r) => setTimeout(r, 40));
    }
    return prisma.auditLog.findMany({ where, orderBy: { id: "asc" } });
  };

  const waitForCalls = async (spy) => {
    for (let i = 0; i < 50 && spy.mock.calls.length === 0; i += 1) await new Promise((r) => setTimeout(r, 40));
  };

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    bcrypt = require("bcryptjs");

    await prisma.$executeRawUnsafe(
      'TRUNCATE "AuditLog","Session","Patient","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE',
    );
    const password = await bcrypt.hash(PASSWORD, 4);
    const mk = (data) => prisma.user.create({ data: { password, phoneNumber: "0300", hospital: "H", ...data } });
    const doctor = await mk({ fullName: "Dr A", email: "a@t.io", role: "DOCTOR" });
    const reception = await mk({ fullName: "Rec", email: "r@t.io", role: "RECEPTIONIST" });
    await mk({ fullName: "Lock Me", email: "lock@t.io", role: "DOCTOR" });
    await mk({ fullName: "Lock Two", email: "lock2@t.io", role: "DOCTOR" });
    await mk({ fullName: "Lock Three", email: "lock3@t.io", role: "DOCTOR" });
    Object.assign(ids, { doctor: doctor.id, reception: reception.id });
    const patient = await prisma.patient.create({
      data: {
        fullName: "Audit Patient",
        dateOfBirth: new Date("1985-05-01"),
        gender: "MALE",
        phoneNumber: "0300-1",
        cnic: "35202-9999999-9",
        bloodGroup: "A+",
        createdByReceptionistId: reception.id,
      },
    });
    ids.patient = patient.id;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  describe("login", () => {
    test("returns an access token and a refresh token, and never the password or lockout fields", async () => {
      const res = await login("a@t.io");
      expect(res.status).toBe(200);
      expect(res.body.token).toEqual(expect.any(String));
      expect(res.body.refreshToken.length).toBeGreaterThan(40);
      expect(res.body.user).toMatchObject({ email: "a@t.io", role: "DOCTOR" });
      expect(res.body.user.password).toBeUndefined();
      expect(res.body.user.failedLoginCount).toBeUndefined();
      expect(res.body.user.lockedUntil).toBeUndefined();
    });

    test("stores only a hash of the refresh token", async () => {
      const res = await login("a@t.io");
      const rows = await prisma.session.findMany({ where: { userId: ids.doctor } });
      expect(rows.some((r) => r.refreshHash === res.body.refreshToken)).toBe(false);
      expect(rows.every((r) => /^[0-9a-f]{64}$/.test(r.refreshHash))).toBe(true);
    });

    test("unknown email and wrong password give the same response", async () => {
      const unknown = await login("nobody@t.io");
      const wrong = await login("a@t.io", "wrong-password");
      expect(unknown.status).toBe(401);
      expect(wrong.status).toBe(401);
      expect(unknown.body).toEqual(wrong.body);
    });

    test("locks the account after repeated failures, even for the right password, without saying so", async () => {
      for (let i = 0; i < 3; i += 1) await login("lock@t.io", "wrong-password");
      const locked = await login("lock@t.io");
      const wrong = await login("lock@t.io", "wrong-password");
      expect(locked.status).toBe(401);
      expect(locked.body).toEqual(wrong.body);
      expect(locked.body.message).toBe("Invalid email or password");

      const audit = await waitForAudit({ action: "LOGIN_LOCKED" }, { count: 2 });
      expect(audit.length).toBeGreaterThanOrEqual(2);
    });

    test("a lockout ends and a successful login resets the counter", async () => {
      for (let i = 0; i < 3; i += 1) await login("lock2@t.io", "wrong-password");
      expect((await login("lock2@t.io")).status).toBe(401);
      const user = await prisma.user.findUnique({ where: { email: "lock2@t.io" } });
      await prisma.loginFailure.updateMany({ where: { userId: user.id }, data: { lockedUntil: new Date(Date.now() - 1000) } });
      expect((await login("lock2@t.io")).status).toBe(200);
      expect(await prisma.loginFailure.count({ where: { userId: user.id } })).toBe(0);
    });

    test("a lockout from another address does not keep the real user out", async () => {
      const user = await prisma.user.findUnique({ where: { email: "a@t.io" } });
      await prisma.loginFailure.create({ data: { userId: user.id, ip: "203.0.113.9", count: 5, lockedUntil: new Date(Date.now() + 600000) } });
      expect((await login("a@t.io")).status).toBe(200);
    });

    test("parallel wrong guesses cannot dodge the lock", async () => {
      await Promise.all(Array.from({ length: 8 }, () => login("lock3@t.io", "wrong-password")));
      expect((await login("lock3@t.io")).status).toBe(401);
      const user = await prisma.user.findUnique({ where: { email: "lock3@t.io" } });
      const row = await prisma.loginFailure.findFirst({ where: { userId: user.id } });
      expect(row.lockedUntil).not.toBeNull();
    });

    test("rejects an oversized password before hashing it", async () => {
      const res = await login("a@t.io", "x".repeat(500));
      expect(res.status).toBe(400);
    });
  });

  describe("sessions", () => {
    test("refresh rotates the refresh token and the new access token works", async () => {
      const first = (await login("a@t.io")).body;
      const refreshed = await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken });
      expect(refreshed.status).toBe(200);
      expect(refreshed.body.refreshToken).not.toBe(first.refreshToken);
      const me = await request.get("/api/patients/my").set(bearer(refreshed.body.token));
      expect(me.status).toBe(200);
    });

    test("a quick replay of a rotated token (second tab, lost response) is refused but does not burn the session", async () => {
      const first = (await login("a@t.io")).body;
      const second = (await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken })).body;
      expect((await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken })).status).toBe(401);
      expect((await request.post("/api/auth/refresh").send({ refreshToken: second.refreshToken })).status).toBe(200);
    });

    test("replaying a rotated refresh token later revokes the whole session", async () => {
      const first = (await login("a@t.io")).body;
      const second = (await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken })).body;
      await prisma.session.updateMany({ where: { userId: ids.doctor, revokedAt: null }, data: { lastUsedAt: new Date(Date.now() - 60000) } });
      const replay = await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken });
      expect(replay.status).toBe(401);
      // the holder of the newest token is cut off too: the session is burnt
      expect((await request.post("/api/auth/refresh").send({ refreshToken: second.refreshToken })).status).toBe(401);
      expect((await request.get("/api/patients/my").set(bearer(second.token))).status).toBe(401);
    });

    test("an expired session cannot be refreshed", async () => {
      const first = (await login("a@t.io")).body;
      await prisma.session.updateMany({
        where: { userId: ids.doctor, revokedAt: null },
        data: { expiresAt: new Date(Date.now() - 1000) },
      });
      expect((await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken })).status).toBe(401);
    });

    test("a session cannot be renewed past its absolute lifetime, however often it is used", async () => {
      const first = (await login("a@t.io")).body;
      await prisma.session.updateMany({
        where: { userId: ids.doctor, revokedAt: null },
        data: { createdAt: new Date(Date.now() - 8 * 24 * 3600 * 1000) },
      });
      expect((await request.post("/api/auth/refresh").send({ refreshToken: first.refreshToken })).status).toBe(401);
    });

    test("an admin password reset signs the user out everywhere", async () => {
      const { tokenFor } = require("./helpers/session");
      const admin = await prisma.user.create({ data: { fullName: "Adm", email: "adm@t.io", role: "SYSTEM_ADMIN", password: "x", phoneNumber: "0", hospital: "H" } });
      const adminToken = await tokenFor(prisma, admin.id);
      const victim = (await login("a@t.io")).body;
      expect((await request.get("/api/patients/my").set(bearer(victim.token))).status).toBe(200);
      const res = await request.patch(`/api/admin/users/${ids.doctor}`).set(bearer(adminToken)).send({ password: "brand-new-pass-1" });
      expect(res.status).toBe(200);
      expect((await request.get("/api/patients/my").set(bearer(victim.token))).status).toBe(401);
      expect((await request.post("/api/auth/refresh").send({ refreshToken: victim.refreshToken })).status).toBe(401);
      // put the password back for later tests
      await prisma.user.update({ where: { id: ids.doctor }, data: { password: await bcrypt.hash(PASSWORD, 4) } });
    });

    test("purging removes dead sessions but keeps live ones", async () => {
      const { purgeStaleSessions } = require("../services/sessionService");
      const old = new Date(Date.now() - 3 * 24 * 3600 * 1000);
      const dead = await prisma.session.create({ data: { userId: ids.doctor, refreshHash: "dead-hash", expiresAt: old } });
      const live = await prisma.session.create({ data: { userId: ids.doctor, refreshHash: "live-hash", expiresAt: new Date(Date.now() + 3600000) } });
      await purgeStaleSessions();
      expect(await prisma.session.findUnique({ where: { id: dead.id } })).toBeNull();
      expect(await prisma.session.findUnique({ where: { id: live.id } })).not.toBeNull();
    });

    test("garbage refresh tokens are refused", async () => {
      expect((await request.post("/api/auth/refresh").send({ refreshToken: "x".repeat(64) })).status).toBe(401);
      expect((await request.post("/api/auth/refresh").send({})).status).toBe(400);
    });

    test("logout invalidates the access token immediately", async () => {
      const { token, refreshToken } = (await login("a@t.io")).body;
      expect((await request.get("/api/patients/my").set(bearer(token))).status).toBe(200);
      expect((await request.post("/api/auth/logout").set(bearer(token))).status).toBe(200);
      expect((await request.get("/api/patients/my").set(bearer(token))).status).toBe(401);
      expect((await request.post("/api/auth/refresh").send({ refreshToken })).status).toBe(401);
    });

    test("logout works with only the refresh token (expired access token) and never errors", async () => {
      const { token, refreshToken } = (await login("a@t.io")).body;
      expect((await request.post("/api/auth/logout").send({ refreshToken })).status).toBe(200);
      expect((await request.get("/api/patients/my").set(bearer(token))).status).toBe(401);
      expect((await request.post("/api/auth/refresh").send({ refreshToken })).status).toBe(401);
      // idempotent, and garbage is not an error
      expect((await request.post("/api/auth/logout").send({ refreshToken })).status).toBe(200);
      expect((await request.post("/api/auth/logout").send({ refreshToken: "nonsense" })).status).toBe(200);
      expect((await request.post("/api/auth/logout").set(bearer("not.a.jwt")).send({})).status).toBe(200);
    });

    test("tokens without a session id (issued before sessions existed) are refused", async () => {
      const { sign } = require("../utils/jwt");
      const legacy = sign({ userId: ids.doctor });
      expect((await request.get("/api/patients/my").set(bearer(legacy))).status).toBe(401);
    });

    test("changing the password signs out the other devices but not this one", async () => {
      const here = (await login("a@t.io")).body;
      const elsewhere = (await login("a@t.io")).body;
      const res = await request
        .patch("/api/auth/me")
        .set(bearer(here.token))
        .send({ currentPassword: PASSWORD, newPassword: PASSWORD });
      expect(res.status).toBe(200);
      expect((await request.get("/api/patients/my").set(bearer(elsewhere.token))).status).toBe(401);
      expect((await request.get("/api/patients/my").set(bearer(here.token))).status).toBe(200);
    });
  });

  describe("audit log", () => {
    test("records a patient read with ids only", async () => {
      const { token } = (await login("r@t.io")).body;
      await request.get(`/api/patients/${ids.patient}?cnic=35202-9999999-9`).set(bearer(token));
      const rows = await waitForAudit({ userId: ids.reception, patientId: ids.patient, action: "READ" });
      expect(rows[0]).toMatchObject({
        userRole: "RECEPTIONIST",
        method: "GET",
        route: "/api/patients/:id",
        statusCode: 200,
        entity: "patients",
        entityId: ids.patient,
      });
      expect(JSON.stringify(rows)).not.toMatch(/35202|Audit Patient/);
    });

    test("records writes", async () => {
      const { token } = (await login("r@t.io")).body;
      const res = await request.put(`/api/patients/${ids.patient}`).set(bearer(token)).send({
        fullName: "Audit Patient",
        dateOfBirth: "1985-05-01",
        gender: "MALE",
        phoneNumber: "0300-1",
        cnic: "35202-9999999-9",
        bloodGroup: "A+",
        weight: 70,
      });
      expect(res.status).toBe(200);
      const rows = await waitForAudit({ userId: ids.reception, action: "WRITE", patientId: ids.patient });
      expect(rows[0]).toMatchObject({ method: "PUT", statusCode: 200, route: "/api/patients/:id" });
    });

    test("records denied access, including for unauthenticated callers", async () => {
      const { token } = (await login("r@t.io")).body;
      await request.get("/api/patients/my").set(bearer(token)); // receptionist on a doctor route
      const denied = await waitForAudit({ userId: ids.reception, action: "DENIED" });
      expect(denied[0]).toMatchObject({ route: "/api/patients/my", statusCode: 403 });

      await request.get("/api/patients/my");
      const anon = await waitForAudit({ userId: null, action: "DENIED" });
      expect(anon.length).toBeGreaterThanOrEqual(1);
    });

    test("records logins and failed logins without the email or password", async () => {
      await login("a@t.io", "wrong-password");
      const failed = await waitForAudit({ action: "LOGIN_FAILED" });
      expect(failed.length).toBeGreaterThanOrEqual(1);
      const ok = await waitForAudit({ action: "LOGIN_SUCCESS", userId: ids.doctor });
      expect(ok.length).toBeGreaterThanOrEqual(1);
      expect(JSON.stringify(await prisma.auditLog.findMany())).not.toMatch(/wrong-password|Correct-horse|a@t\.io/);
    });

    test("an audit write failure does not break the request", async () => {
      const spy = jest.spyOn(prisma.auditLog, "create").mockRejectedValue(new Error("db down"));
      const res = await request.get("/api/health");
      expect(res.status).toBe(200);
      const { token } = (await login("r@t.io")).body;
      const read = await request.get(`/api/patients/${ids.patient}`).set(bearer(token));
      expect(read.status).toBe(200);
      await waitForCalls(spy);
      expect(spy).toHaveBeenCalled();
      spy.mockRestore();
    });
  });
});
