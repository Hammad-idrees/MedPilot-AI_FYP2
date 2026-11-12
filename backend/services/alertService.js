const crypto = require("crypto");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { NotFoundError } = require("../utils/errors");

// Raising alerts is the only way alerts are created, so de-duplication and limits live here.
//
// De-duplication: one open, unacknowledged alert per patient + type + key. A repeat folds into it
// (occurrences + 1) instead of adding a row; the database enforces this with a partial unique index, so
// concurrent requests cannot create two. Once a doctor acknowledges an alert, a new occurrence is
// news again and raises a fresh one.
// Limit: a patient with MAX_OPEN_PER_PATIENT unacknowledged alerts gets no further non-critical ones.
// Raising never throws: a failed alert must not undo the lab report or prescription that caused it.

const SEVERITY_ORDER = ["INFO", "WARNING", "CRITICAL"];
const MAX_OPEN_PER_PATIENT = 30;
const MAX_MESSAGE_LENGTH = 500;
const MAX_LIST_ROWS = 100;

// The key can name a drug or a diagnosis, so only a hash of it is stored in the clear.
const hashKey = (key) => crypto.createHash("sha256").update(String(key)).digest("hex").slice(0, 24);
const maxSeverity = (a, b) => (SEVERITY_ORDER.indexOf(a) >= SEVERITY_ORDER.indexOf(b) ? a : b);
const openFilter = { resolvedAt: null, acknowledgedAt: null };

// Folds a repeat into the open alert. The update is conditional on the alert still being open, so a
// doctor acknowledging between the read and the write cannot swallow the new occurrence: it returns
// null and the caller raises a fresh alert instead. The message only changes when the repeat is at
// least as severe, so a critical alert never carries a milder text.
async function foldIntoExisting(where, { severity, message }) {
  const existing = await prisma.alert.findFirst({ where: { ...where, ...openFilter } });
  if (!existing) return null;
  const { count } = await prisma.alert.updateMany({
    where: { id: existing.id, ...openFilter },
    data: {
      occurrences: { increment: 1 },
      lastRaisedAt: new Date(),
      severity: maxSeverity(existing.severity, severity),
      ...(SEVERITY_ORDER.indexOf(severity) >= SEVERITY_ORDER.indexOf(existing.severity) ? { message } : {}),
    },
  });
  if (count !== 1) return null;
  return prisma.alert.findUnique({ where: { id: existing.id } });
}

/**
 * @param {object} a
 * @param {"CRITICAL_LAB"|"DRUG_CONFLICT"|"HIGH_RISK"|"FOLLOW_UP_DUE"} a.type
 * @param {"INFO"|"WARNING"|"CRITICAL"} a.severity
 * @param {number} a.patientId
 * @param {string} a.dedupeKey what the alert is about (test code, flag id, condition key)
 * @param {string} a.message shown to the doctor; encrypted at rest
 * @param {number} [a.recipientId] defaults to the patient's assigned doctor
 * @returns {Promise<{alert: object, created: boolean}|null>} null when skipped or on error
 */
async function raise({ type, severity, patientId, dedupeKey, message, sourceType, sourceId, recipientId }) {
  try {
    const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { assignedDoctorId: true } });
    if (!patient) return null;

    const key = hashKey(dedupeKey);
    const text = String(message).slice(0, MAX_MESSAGE_LENGTH);
    const where = { patientId, type, dedupeKey: key };

    const folded = await foldIntoExisting(where, { severity, message: text });
    if (folded) return { alert: folded, created: false, awaitingDoctor: folded.recipientId === null };

    if (severity !== "CRITICAL") {
      const open = await prisma.alert.count({ where: { patientId, ...openFilter } });
      if (open >= MAX_OPEN_PER_PATIENT) {
        logger.warn("Alert skipped: patient already has the maximum number of open alerts", { patientId, type });
        return null;
      }
    }

    // Two attempts: losing a race to an identical request (unique index) means folding into the winner's
    // alert, unless that alert was acknowledged in the meantime, in which case this is news again.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        const alert = await prisma.alert.create({
          data: {
            type,
            severity,
            patientId,
            recipientId: recipientId ?? patient.assignedDoctorId ?? null,
            dedupeKey: key,
            message: text,
            sourceType: sourceType ?? null,
            sourceId: sourceId ?? null,
          },
        });
        logger.info("Alert raised", { alertId: alert.id, type, severity, patientId });
        return { alert, created: true, awaitingDoctor: alert.recipientId === null };
      } catch (error) {
        if (error.code !== "P2002") throw error;
        const alert = await foldIntoExisting(where, { severity, message: text });
        if (alert) return { alert, created: false, awaitingDoctor: alert.recipientId === null };
      }
    }
    return null;
  } catch (error) {
    logger.error("Raising an alert failed", { type, patientId, message: error.message });
    return null;
  }
}

// ---- reading and acting on alerts (the signed-in doctor's own) --------------------------------------

async function listForDoctor(doctorId, { status = "open", limit = MAX_LIST_ROWS } = {}) {
  const take = Math.min(Math.max(Number(limit) || MAX_LIST_ROWS, 1), MAX_LIST_ROWS);
  // Only the doctor's current patients: alerts about a patient reassigned elsewhere are not theirs to see.
  const where = {
    recipientId: doctorId,
    patient: { assignedDoctorId: doctorId },
    ...(status === "open" ? { resolvedAt: null } : {}),
  };
  const [rows, unreadCount] = await Promise.all([
    prisma.alert.findMany({
      where,
      // sorted in the database so the cut-off can never drop an unread critical alert:
      // unacknowledged first, then most severe (enum order INFO < WARNING < CRITICAL), then newest
      orderBy: [{ acknowledgedAt: { sort: "asc", nulls: "first" } }, { severity: "desc" }, { lastRaisedAt: "desc" }],
      take: take + 1,
      include: { patient: { select: { id: true, fullName: true } } },
    }),
    countUnread(doctorId),
  ]);
  return { alerts: rows.slice(0, take), truncated: rows.length > take, unreadCount };
}

const countUnread = (doctorId) =>
  prisma.alert.count({ where: { recipientId: doctorId, patient: { assignedDoctorId: doctorId }, ...openFilter } });

async function loadOwned(doctorId, alertId) {
  const alert = await prisma.alert.findUnique({ where: { id: alertId } });
  // someone else's alert is reported as missing, so ids cannot be probed
  if (!alert || alert.recipientId !== doctorId) throw new NotFoundError("Alert not found");
  return alert;
}

async function acknowledge(doctorId, alertId) {
  const alert = await loadOwned(doctorId, alertId);
  if (alert.acknowledgedAt) return alert;
  return prisma.alert.update({ where: { id: alert.id }, data: { acknowledgedAt: new Date(), acknowledgedById: doctorId } });
}

async function resolve(doctorId, alertId) {
  const alert = await loadOwned(doctorId, alertId);
  if (alert.resolvedAt) return alert;
  return prisma.alert.update({
    where: { id: alert.id },
    data: {
      resolvedAt: new Date(),
      ...(alert.acknowledgedAt ? {} : { acknowledgedAt: new Date(), acknowledgedById: doctorId }),
    },
  });
}

/** Open alerts follow the patient to a new doctor (or wait unassigned when the assignment is removed). */
async function reassignOpenAlerts(patientId, doctorId) {
  await prisma.alert.updateMany({ where: { patientId, resolvedAt: null }, data: { recipientId: doctorId } });
}

/** Close the alerts that exist only because of one source (a follow-up that is now done). */
async function resolveBySource(sourceType, sourceId) {
  await prisma.alert.updateMany({
    where: { sourceType, sourceId, resolvedAt: null },
    data: { resolvedAt: new Date() },
  });
}

module.exports = {
  raise,
  listForDoctor,
  countUnread,
  acknowledge,
  resolve,
  reassignOpenAlerts,
  resolveBySource,
  MAX_OPEN_PER_PATIENT,
};
