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

describeDb("admin user management covers every account role (integration)", () => {
  let request;
  let prisma;
  const tokens = {};
  const ids = {};
  const auth = (who) => ({ Authorization: `Bearer ${tokens[who]}` });
  const mk = (data) => prisma.user.create({ data: { password: "x", phoneNumber: "0300", hospital: "H", ...data } });

  beforeAll(async () => {
    request = require("supertest")(require("../app"));
    prisma = require("../utils/prisma");
    await prisma.$executeRawUnsafe('TRUNCATE "Alert","Patient","Session","User","DoctorProfile","ReceptionistProfile" RESTART IDENTITY CASCADE');
    for (const [key, role] of [["admin", "SYSTEM_ADMIN"], ["doctor", "DOCTOR"], ["reception", "RECEPTIONIST"], ["labAdmin", "LAB_ADMIN"], ["researcher", "RESEARCHER"], ["student", "STUDENT"]]) {
      const user = await mk({ fullName: `${key} user`, email: `${key}@t.io`, role });
      ids[key] = user.id;
      tokens[key] = await tokenFor(prisma, user.id);
    }
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test.each([["LAB_ADMIN", "labAdmin"], ["RESEARCHER", "researcher"], ["STUDENT", "student"], ["DOCTOR", "doctor"], ["RECEPTIONIST", "reception"]])(
    "the list can be filtered by %s",
    async (role, key) => {
      const res = await request.get("/api/admin/users").query({ role }).set(auth("admin"));
      expect(res.status).toBe(200);
      expect(res.body.users.map((u) => u.id)).toEqual([ids[key]]);
    },
  );

  test("an unknown role filter is still refused", async () => {
    const res = await request.get("/api/admin/users").query({ role: "SYSTEM_ADMIN" }).set(auth("admin"));
    expect(res.status).toBe(400);
    expect((await request.get("/api/admin/users").query({ role: "nonsense" }).set(auth("admin"))).status).toBe(400);
  });

  test("the admin can edit a researcher's details", async () => {
    const res = await request.patch(`/api/admin/users/${ids.researcher}`).set(auth("admin")).send({ fullName: "Renamed Researcher", hospital: "New Hospital" });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ fullName: "Renamed Researcher", hospital: "New Hospital", role: "RESEARCHER" });
  });

  test("a password reset signs the account out everywhere", async () => {
    const before = await prisma.session.count({ where: { userId: ids.labAdmin, revokedAt: null } });
    expect(before).toBeGreaterThan(0);
    const res = await request.patch(`/api/admin/users/${ids.labAdmin}`).set(auth("admin")).send({ password: "A-New-Password-1" });
    expect(res.status).toBe(200);
    expect(await prisma.session.count({ where: { userId: ids.labAdmin, revokedAt: null } })).toBe(0);
  });

  test("the admin can delete a student account", async () => {
    const res = await request.delete(`/api/admin/users/${ids.student}`).set(auth("admin"));
    expect(res.status).toBe(200);
    expect(await prisma.user.findUnique({ where: { id: ids.student } })).toBeNull();
  });

  test("a doctor with assigned patients still cannot be deleted", async () => {
    await prisma.patient.create({
      data: {
        fullName: "Assigned Patient",
        dateOfBirth: new Date("1980-01-01"),
        gender: "MALE",
        phoneNumber: "0300",
        cnic: "35202-5-5",
        bloodGroup: "O+",
        createdByReceptionistId: ids.reception,
        assignedDoctorId: ids.doctor,
      },
    });
    const res = await request.delete(`/api/admin/users/${ids.doctor}`).set(auth("admin"));
    expect(res.status).toBe(400);
    expect(await prisma.user.findUnique({ where: { id: ids.doctor } })).not.toBeNull();
  });

  test("the system admin cannot be edited or deleted this way, and others cannot use these routes", async () => {
    expect((await request.patch(`/api/admin/users/${ids.admin}`).set(auth("admin")).send({ fullName: "X" })).status).toBe(400);
    expect((await request.delete(`/api/admin/users/${ids.admin}`).set(auth("admin"))).status).toBe(400);
    expect((await request.get("/api/admin/users").set(auth("doctor"))).status).toBe(403);
    expect((await request.get("/api/admin/users").set(auth("researcher"))).status).toBe(403);
  });
});
