// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
// The database guard for care-gap follow-ups: a partial unique index on FollowUp (patientId, sourceId) for OPEN care-gap rows, and the
// service answering a lost race with the winner's follow-up. The in-process lock is bypassed on purpose (two server processes do not share it).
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

describeDb("care-gap follow-up race (integration)", () => {
  let f;
  let patient;
  let service;

  const followUp = (data = {}) =>
    f.prisma.followUp.create({
      data: { patientId: patient.id, createdById: f.ids.doctor, assigneeId: f.ids.doctor, task: "Care gap: test", dueDate: new Date(), sourceType: "careGap", sourceId: 2, ...data },
    });
  const careGapCount = (extra = {}) => f.prisma.followUp.count({ where: { patientId: patient.id, sourceType: "careGap", ...extra } });

  beforeAll(async () => {
    f = await require("./helpers/predictiveFixtures").createFixtures();
    service = require("../services/careGapService");
  });
  afterAll(async () => {
    await f.prisma.$disconnect();
  });
  beforeEach(async () => {
    await f.prisma.followUp.deleteMany();
    await f.prisma.riskProfile.deleteMany();
    await f.prisma.labResult.deleteMany();
    await f.prisma.labReport.deleteMany();
    patient = await f.makePatient();
  });

  describe("the index", () => {
    test("exists, is unique and partial", async () => {
      const [row] = await f.prisma.$queryRawUnsafe(`SELECT indexdef FROM pg_indexes WHERE indexname = 'FollowUp_one_open_care_gap_per_rule'`);
      expect(row.indexdef).toMatch(/CREATE UNIQUE INDEX/);
      expect(row.indexdef).toMatch(/\("patientId", "sourceId"\)/);
      expect(row.indexdef).toMatch(/WHERE/);
    });

    test("two parallel inserts of the same open care-gap follow-up: exactly one wins, the other is a P2002", async () => {
      const results = await Promise.allSettled([followUp(), followUp()]);
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected");
      expect(rejected.reason.code).toBe("P2002");
      expect(await careGapCount()).toBe(1);
    });

    test("a closed follow-up does not block a new open one, and a second open one still cannot be added", async () => {
      const first = await followUp();
      await f.prisma.followUp.update({ where: { id: first.id }, data: { status: "DONE" } });
      await followUp(); // allowed: the first is closed
      await followUp({ status: "CANCELLED" }); // closed rows are never constrained
      await expect(followUp()).rejects.toMatchObject({ code: "P2002" });
      expect(await careGapCount()).toBe(3);
      expect(await careGapCount({ status: "OPEN" })).toBe(1);
    });

    test("other rules, other patients and other follow-up sources are not constrained", async () => {
      await followUp({ sourceId: 2 });
      await followUp({ sourceId: 3 });
      const other = await f.makePatient();
      await followUp({ patientId: other.id, sourceId: 2 });
      await followUp({ sourceType: "alert", sourceId: 2 });
      await followUp({ sourceType: "alert", sourceId: 2 });
      await followUp({ sourceType: null, sourceId: null });
      await followUp({ sourceType: null, sourceId: null });
      expect(await f.prisma.followUp.count()).toBe(7);
    });
  });

  describe("the service", () => {
    // a diabetic patient with no UACR: the uacr-annual rule applies and is overdue
    const gapFor = async () => {
      await f.prisma.riskProfile.create({ data: { patientId: patient.id, hasDiabetes: true } });
      const { gaps } = await service.careGaps(f.ids.doctor, patient.id);
      const gap = gaps.find((g) => g.ruleId === "uacr-annual");
      expect(gap.status).not.toBe("ok");
      return gap;
    };
    const due = "2026-12-31";

    test("two parallel creations that both pass the check (as two processes would): one created, one returns the existing follow-up", async () => {
      const gap = await gapFor();
      const row = await f.prisma.patient.findUnique({ where: { id: patient.id } });
      const results = await Promise.all([service.createOnce(f.ids.doctor, row, gap, due), service.createOnce(f.ids.doctor, row, gap, due)]);

      expect(results.filter((r) => r.created)).toHaveLength(1);
      expect(results.filter((r) => !r.created)).toHaveLength(1);
      expect(results[0].followUp.id).toBe(results[1].followUp.id);
      expect(await careGapCount({ status: "OPEN" })).toBe(1);
    });

    test("five parallel creations: one row, every caller gets that follow-up", async () => {
      const gap = await gapFor();
      const row = await f.prisma.patient.findUnique({ where: { id: patient.id } });
      const results = await Promise.all(Array.from({ length: 5 }, () => service.createOnce(f.ids.doctor, row, gap, due)));
      expect(new Set(results.map((r) => r.followUp.id)).size).toBe(1);
      expect(results.filter((r) => r.created)).toHaveLength(1);
      expect(await careGapCount()).toBe(1);
    });

    test("the public service entry point still creates once, repeats as created:false, and creates anew after the first is closed", async () => {
      await gapFor();
      const first = await service.createCareGapFollowUp(f.ids.doctor, patient.id, { ruleId: "uacr-annual" });
      const second = await service.createCareGapFollowUp(f.ids.doctor, patient.id, { ruleId: "uacr-annual" });
      expect([first.created, second.created]).toEqual([true, false]);
      await f.prisma.followUp.update({ where: { id: first.followUp.id }, data: { status: "DONE" } });
      const third = await service.createCareGapFollowUp(f.ids.doctor, patient.id, { ruleId: "uacr-annual" });
      expect(third.created).toBe(true);
      expect(third.followUp.id).not.toBe(first.followUp.id);
    });

    test("an unrelated database error is not swallowed as a lost race", async () => {
      const gap = await gapFor();
      const row = await f.prisma.patient.findUnique({ where: { id: patient.id } });
      // a patient that does not exist makes the insert fail with a foreign-key error (and the ownership check fails first): either way it surfaces
      await expect(service.createOnce(f.ids.doctor, { ...row, id: 999999 }, gap, due)).rejects.toBeDefined();
      expect(await careGapCount()).toBe(0);
    });
  });

  describe("the migration", () => {
    test("closes older duplicates and keeps the oldest open one before building the index", async () => {
      // replay the clean-up statement of the migration against rows that the index would normally forbid
      const { readFileSync } = require("fs");
      const sql = readFileSync(require("path").join(__dirname, "../prisma/migrations/20261126120000_followup_one_open_care_gap/migration.sql"), "utf8");
      const cleanup = sql.slice(sql.indexOf("UPDATE"), sql.indexOf("CREATE UNIQUE INDEX"));
      await f.prisma.$executeRawUnsafe('DROP INDEX "FollowUp_one_open_care_gap_per_rule"');
      try {
        const a = await followUp();
        const b = await followUp();
        const c = await followUp({ sourceId: 3 });
        await f.prisma.$executeRawUnsafe(cleanup);
        const status = async (id) => (await f.prisma.followUp.findUnique({ where: { id } })).status;
        expect([await status(a.id), await status(b.id), await status(c.id)]).toEqual(["OPEN", "CANCELLED", "OPEN"]);
      } finally {
        await f.prisma.followUp.deleteMany();
        await f.prisma.$executeRawUnsafe(sql.slice(sql.indexOf("CREATE UNIQUE INDEX")));
      }
    });
  });
});
