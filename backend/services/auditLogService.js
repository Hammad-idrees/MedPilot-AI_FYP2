const prisma = require("../utils/prisma");

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

// a bare date (2026-09-30) means "through the end of that day"
const endExclusive = (to) => {
  const d = new Date(to);
  return /^\d{4}-\d{2}-\d{2}$/.test(to) ? new Date(d.getTime() + 24 * 60 * 60 * 1000) : d;
};

/** Newest first. Filters are all optional and already validated by the route's validator. */
async function listAuditLogs({ userId, patientId, action, from, to, page = 1, limit = DEFAULT_LIMIT }) {
  const take = Math.min(Math.max(Number(limit) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const skip = (Math.max(Number(page) || 1, 1) - 1) * take;
  const where = {
    ...(userId ? { userId: Number(userId) } : {}),
    ...(patientId ? { patientId: Number(patientId) } : {}),
    ...(action ? { action } : {}),
    ...(from || to ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lt: endExclusive(to) } : {}) } } : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, take, skip }),
  ]);

  // show who did it without a second round trip from the UI
  const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean))];
  const users = userIds.length
    ? await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, fullName: true } })
    : [];
  const names = new Map(users.map((u) => [u.id, u.fullName]));

  return {
    total,
    page: Math.max(Number(page) || 1, 1),
    limit: take,
    logs: rows.map((r) => ({ ...r, userName: r.userId ? (names.get(r.userId) ?? null) : null })),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
// A typo such as AUDIT_RETENTION_DAYS=1 must not be able to wipe the log, so very short periods are ignored.
const MIN_RETENTION_DAYS = 30;
const MAX_RETENTION_DAYS = 36500;
const PURGE_BATCH_SIZE = 5000;

function configuredRetentionDays(env) {
  const raw = env.AUDIT_RETENTION_DAYS;
  if (typeof raw !== "string" || !/^\d+$/.test(raw.trim())) return null;
  const days = Number(raw);
  return days >= MIN_RETENTION_DAYS && days <= MAX_RETENTION_DAYS ? days : null;
}

/**
 * Deletes audit rows older than AUDIT_RETENTION_DAYS (at least 30). Unset or unsafe values keep everything.
 * Works in batches so a large table never holds one long lock.
 */
async function purgeExpiredAuditLogs({ now = new Date(), env = process.env, batchSize = PURGE_BATCH_SIZE } = {}) {
  const retentionDays = configuredRetentionDays(env);
  if (retentionDays === null) return { deleted: 0, retentionDays: null };

  const cutoff = new Date(now.getTime() - retentionDays * DAY_MS);
  let deleted = 0;
  for (;;) {
    const batch = await prisma.auditLog.findMany({ where: { createdAt: { lt: cutoff } }, select: { id: true }, orderBy: { id: "asc" }, take: batchSize });
    if (batch.length === 0) break;
    const result = await prisma.auditLog.deleteMany({ where: { id: { in: batch.map((row) => row.id) } } });
    deleted += result.count;
    if (batch.length < batchSize) break;
  }
  return { deleted, retentionDays };
}

module.exports = { listAuditLogs, purgeExpiredAuditLogs };
