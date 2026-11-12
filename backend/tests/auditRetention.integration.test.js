// Runs against a real Postgres. Set TEST_DATABASE_URL (migrated database) to enable.
const TEST_DB = process.env.TEST_DATABASE_URL;
const describeDb = TEST_DB ? describe : describe.skip;

if (TEST_DB && !/test/i.test(new URL(TEST_DB).pathname)) {
  throw new Error("TEST_DATABASE_URL must point at a database whose name contains 'test'");
}
if (TEST_DB) {
  process.env.DATABASE_URL = TEST_DB;
  process.env.JWT_SECRET = process.env.JWT_SECRET || "test-secret";
}

const DAY_MS = 24 * 60 * 60 * 1000;

describeDb("audit log retention (integration)", () => {
  let prisma;
  let service;
  const now = new Date("2026-10-10T12:00:00Z");
  const row = (daysOld, over = {}) => ({
    action: "READ",
    method: "GET",
    route: "/api/patients/:id",
    statusCode: 200,
    createdAt: new Date(now.getTime() - daysOld * DAY_MS),
    ...over,
  });
  const count = () => prisma.auditLog.count();

  beforeAll(() => {
    prisma = require("../utils/prisma");
    service = require("../services/auditLogService");
  });

  beforeEach(async () => {
    await prisma.$executeRawUnsafe('TRUNCATE "AuditLog" RESTART IDENTITY');
    await prisma.auditLog.createMany({ data: [row(1), row(40), row(100), row(400), row(800)] });
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  test("keeps everything when no retention period is configured", async () => {
    expect(await service.purgeExpiredAuditLogs({ now, env: {} })).toEqual({ deleted: 0, retentionDays: null });
    expect(await count()).toBe(5);
  });

  test("deletes only rows older than the retention period", async () => {
    const result = await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: "365" } });
    expect(result).toEqual({ deleted: 2, retentionDays: 365 });
    const remaining = (await prisma.auditLog.findMany({ orderBy: { createdAt: "desc" } })).map((r) => Math.round((now - r.createdAt) / DAY_MS));
    expect(remaining).toEqual([1, 40, 100]);
  });

  test("a row exactly at the boundary is kept", async () => {
    await prisma.auditLog.create({ data: row(365) });
    await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: "365" } });
    const ages = (await prisma.auditLog.findMany()).map((r) => Math.round((now - r.createdAt) / DAY_MS));
    expect(ages).toContain(365);
  });

  test.each([["29"], ["0"], ["-5"], ["abc"], [""], ["3.5"], ["10000000"]])("ignores an unsafe value like %p so a typo cannot wipe the log", async (value) => {
    const result = await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: value } });
    expect(result.deleted).toBe(0);
    expect(await count()).toBe(5);
  });

  test("the smallest allowed period is 30 days", async () => {
    const result = await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: "30" } });
    expect(result).toEqual({ deleted: 4, retentionDays: 30 });
  });

  test("works through more rows than one batch", async () => {
    await prisma.auditLog.createMany({ data: Array.from({ length: 25 }, () => row(500)) });
    const result = await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: "365" }, batchSize: 10 });
    expect(result.deleted).toBe(27);
    expect(await count()).toBe(3);
  });

  test("running it again deletes nothing more", async () => {
    await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: "365" } });
    expect((await service.purgeExpiredAuditLogs({ now, env: { AUDIT_RETENTION_DAYS: "365" } })).deleted).toBe(0);
  });
});
