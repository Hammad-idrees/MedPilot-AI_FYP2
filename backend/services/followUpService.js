const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const alertService = require("./alertService");
const { ForbiddenError, NotFoundError, ValidationError } = require("../utils/errors");
const { localToday, calendarDay } = require("../utils/localDay");

const MAX_LIST_ROWS = 200;
// "careGap" is created by careGapService only (sourceId is the rule code); the public follow-up route does not accept it.
const SOURCE_TYPES = ["alert", "diagnosis", "risk", "prescription", "visit", "careGap"];
const DAY_MS = 24 * 60 * 60 * 1000;

// "Today" is the hospital's local calendar date (APP_UTC_OFFSET_MINUTES); due dates are stored as that calendar date.
const startOfDay = (date) => localToday(new Date(date));

async function assertOwnsPatient(doctorId, patientId) {
  const patient = await prisma.patient.findUnique({ where: { id: patientId }, select: { id: true, assignedDoctorId: true } });
  if (!patient) throw new NotFoundError("Patient not found");
  if (patient.assignedDoctorId !== doctorId) throw new ForbiddenError("You can only access your assigned patients");
  return patient;
}

/**
 * A doctor creates a follow-up for one of their patients, optionally from an alert, a diagnosis,
 * a risk result, a prescription or a visit. Creating one from an alert counts as acting on it, so the
 * alert is acknowledged.
 */
async function create(doctorId, { patientId, task, dueDate, sourceType, sourceId }) {
  await assertOwnsPatient(doctorId, patientId);

  if (sourceType !== undefined && sourceType !== null) {
    if (!SOURCE_TYPES.includes(sourceType)) throw new ValidationError(`sourceType must be one of ${SOURCE_TYPES.join(", ")}`);
    if (!Number.isInteger(sourceId)) throw new ValidationError("sourceId is required with sourceType");
  }

  let alert = null;
  if (sourceType === "alert") {
    alert = await prisma.alert.findUnique({ where: { id: sourceId } });
    if (!alert || alert.recipientId !== doctorId || alert.patientId !== patientId) throw new NotFoundError("Alert not found");
  }

  const createFollowUp = prisma.followUp.create({
    data: {
      patientId,
      createdById: doctorId,
      assigneeId: doctorId,
      task: String(task).trim(),
      dueDate: new Date(dueDate),
      sourceType: sourceType ?? null,
      sourceId: sourceType ? sourceId : null,
    },
  });

  // Creating a follow-up from an alert counts as acting on it. One transaction, so a failure cannot leave
  // a follow-up behind that the doctor retries into a duplicate.
  const [followUp] = await prisma.$transaction([
    createFollowUp,
    ...(alert && !alert.acknowledgedAt
      ? [prisma.alert.update({ where: { id: alert.id }, data: { acknowledgedAt: new Date(), acknowledgedById: doctorId } })]
      : []),
  ]);

  logger.info("Follow-up created", { followUpId: followUp.id, patientId, doctorId, sourceType: sourceType ?? null });
  return followUp;
}

const isOverdue = (followUp, now = new Date()) => followUp.status === "OPEN" && followUp.dueDate < startOfDay(now);

async function listForDoctor(doctorId, { status = "OPEN", now = new Date() } = {}) {
  const rows = await prisma.followUp.findMany({
    // only the doctor's current patients: a follow-up about a patient reassigned elsewhere is not theirs to see
    where: { assigneeId: doctorId, patient: { assignedDoctorId: doctorId }, ...(status === "ALL" ? {} : { status }) },
    orderBy: { dueDate: "asc" },
    take: MAX_LIST_ROWS,
    include: { patient: { select: { id: true, fullName: true } } },
  });
  return rows.map((row) => ({ ...row, overdue: isOverdue(row, now) }));
}

async function loadOwned(doctorId, followUpId) {
  const followUp = await prisma.followUp.findUnique({
    where: { id: followUpId },
    include: { patient: { select: { assignedDoctorId: true } } },
  });
  if (!followUp || followUp.assigneeId !== doctorId || followUp.patient.assignedDoctorId !== doctorId) {
    throw new NotFoundError("Follow-up not found");
  }
  return followUp;
}

/** Open follow-ups move with the patient to the new doctor. (When the assignment is removed they simply stop being listed.) */
async function reassignOpenFollowUps(patientId, doctorId) {
  await prisma.followUp.updateMany({ where: { patientId, status: "OPEN" }, data: { assigneeId: doctorId } });
}

async function close(doctorId, followUpId, status) {
  const followUp = await loadOwned(doctorId, followUpId);
  if (followUp.status !== "OPEN") return followUp;
  const updated = await prisma.followUp.update({ where: { id: followUp.id }, data: { status, completedAt: new Date() } });
  // the "overdue" alert has done its job
  await alertService.resolveBySource("followUp", followUp.id);
  return updated;
}

const complete = (doctorId, followUpId) => close(doctorId, followUpId, "DONE");
const cancel = (doctorId, followUpId) => close(doctorId, followUpId, "CANCELLED");

/**
 * Scheduled job: raise one alert for each open follow-up whose due date has passed. A follow-up is only
 * ever alerted once, even if the doctor acknowledges the alert and leaves it open, so a stale task does
 * not nag every hour.
 */
async function raiseOverdueFollowUps(now = new Date()) {
  // Follow-ups the job has already dealt with are excluded in the query, so a backlog of old, already
  // alerted tasks can never fill the batch and starve newer overdue ones.
  const overdue = await prisma.followUp.findMany({
    where: { status: "OPEN", overdueAlertedAt: null, dueDate: { lt: startOfDay(now) } },
    orderBy: { dueDate: "asc" },
    take: 500,
  });

  let raised = 0;
  for (const followUp of overdue) {
    const already = await prisma.alert.count({ where: { sourceType: "followUp", sourceId: followUp.id } });
    if (already > 0) {
      await prisma.followUp.update({ where: { id: followUp.id }, data: { overdueAlertedAt: new Date() } });
      continue;
    }
    const daysLate = Math.max(1, Math.round((startOfDay(now) - calendarDay(followUp.dueDate)) / DAY_MS));
    const result = await alertService.raise({
      type: "FOLLOW_UP_DUE",
      severity: "WARNING",
      patientId: followUp.patientId,
      dedupeKey: `followUp:${followUp.id}`,
      message: `Follow-up overdue by ${daysLate} day${daysLate === 1 ? "" : "s"}: ${followUp.task}`,
      sourceType: "followUp",
      sourceId: followUp.id,
    });
    if (result) {
      await prisma.followUp.update({ where: { id: followUp.id }, data: { overdueAlertedAt: new Date() } });
      if (result.created) raised += 1;
    }
  }
  return raised;
}

module.exports = { create, listForDoctor, complete, cancel, raiseOverdueFollowUps, reassignOpenFollowUps, isOverdue };
