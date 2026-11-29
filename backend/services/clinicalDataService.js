const prisma = require("../utils/prisma");
const alertService = require("./alertService");
const logger = require("../utils/logger");
const { mayWorkOnPatientOf } = require("./riskPatientAccess");
const { ForbiddenError, NotFoundError, ValidationError } = require("../utils/errors");
const {
  ageInYears,
  selectRange,
  flagResult,
  isAbnormal,
  summarizeFlags,
} = require("../utils/labFlagging");

// Doctors may only touch their assigned patients; nurses only the patients of the doctors they are linked to; receptionists act as lab
// staff; students may read fictional demo patients and nothing else.
async function assertPatientAccess(user, patientId, { write = false } = {}) {
  const patient = await prisma.patient.findUnique({
    where: { id: Number(patientId) },
    select: { id: true, dateOfBirth: true, gender: true, assignedDoctorId: true, isDemo: true },
  });
  if (!patient) throw new NotFoundError("Patient not found");

  if (user.role === "STUDENT") {
    if (write || !patient.isDemo) throw new ForbiddenError("Access denied");
    return patient;
  }
  if (user.role === "DOCTOR" && patient.assignedDoctorId !== user.id) {
    throw new ForbiddenError("You can only access your assigned patients");
  }
  if (user.role === "NURSE" && !(await mayWorkOnPatientOf(user.id, patient.assignedDoctorId))) {
    throw new ForbiddenError("You can only access the patients of the doctors you work with");
  }
  if (user.role !== "DOCTOR" && user.role !== "RECEPTIONIST" && user.role !== "NURSE") {
    throw new ForbiddenError("Access denied");
  }
  return patient;
}

// ── Vitals ────────────────────────────────────────────────────────────────────

const VITAL_FIELDS = [
  "systolicBp",
  "diastolicBp",
  "heartRate",
  "respiratoryRate",
  "temperatureC",
  "spo2",
  "glucoseMgDl",
  "weightKg",
];

async function recordVitals(user, payload) {
  await assertPatientAccess(user, payload.patientId, { write: true });

  const measured = VITAL_FIELDS.filter((f) => payload[f] != null);
  if (measured.length === 0) throw new ValidationError("Record at least one vital sign");

  const data = Object.fromEntries(measured.map((f) => [f, Number(payload[f])]));
  const vitals = await prisma.vitals.create({
    data: {
      ...data,
      patientId: Number(payload.patientId),
      recordedById: user.id,
      notes: payload.notes || null,
      recordedAt: payload.recordedAt ? new Date(payload.recordedAt) : undefined,
    },
  });

  logger.info("Vitals recorded", { vitalsId: vitals.id, patientId: vitals.patientId, userId: user.id });
  return vitals;
}

const MAX_LIST_ROWS = 100;

async function listVitals(user, patientId, limit = MAX_LIST_ROWS) {
  await assertPatientAccess(user, patientId);
  return prisma.vitals.findMany({
    where: { patientId: Number(patientId) },
    orderBy: { recordedAt: "desc" },
    take: limit,
  });
}

// ── Labs ──────────────────────────────────────────────────────────────────────

async function loadRanges(testCodes) {
  const rows = await prisma.referenceRange.findMany({ where: { testCode: { in: testCodes } } });
  return rows.reduce((byCode, row) => {
    (byCode[row.testCode] ||= []).push(row);
    return byCode;
  }, {});
}

// Known tests are flagged from the reference table. Unknown tests must bring
// their own unit and may bring their own range; they can never be "critical".
const normalizeUnit = (unit) => String(unit || "").trim().toLowerCase().replace(/\s+/g, "");

function buildLabResult(input, rangesByCode, patientCtx) {
  const code = String(input.testCode || "").trim().toUpperCase();
  const value = Number(input.value);
  if (!code) throw new ValidationError("Each result needs a testCode");
  if (!Number.isFinite(value)) throw new ValidationError(`Value for ${code} must be a number`);

  const registered = rangesByCode[code] || [];
  // Flags are only valid for the registry unit; a value in another unit would be mis-flagged.
  if (registered.length && input.unit && normalizeUnit(input.unit) !== normalizeUnit(registered[0].unit)) {
    throw new ValidationError(
      `${code} is reported in ${registered[0].unit || "no unit"}; convert ${input.unit} before saving`,
    );
  }

  const known = selectRange(registered, patientCtx);
  if (registered.length && !known) {
    return {
      testCode: code,
      testName: registered[0].testName,
      value,
      unit: registered[0].unit,
      refLow: null,
      refHigh: null,
      flag: "NO_REFERENCE",
    };
  }
  if (known) {
    return {
      testCode: code,
      testName: known.testName,
      value,
      unit: known.unit,
      refLow: known.low,
      refHigh: known.high,
      flag: flagResult(value, known),
    };
  }

  const custom = {
    low: input.refLow != null ? Number(input.refLow) : null,
    high: input.refHigh != null ? Number(input.refHigh) : null,
  };
  return {
    testCode: code,
    testName: input.testName || code,
    value,
    unit: input.unit || "",
    refLow: custom.low,
    refHigh: custom.high,
    flag: flagResult(value, custom),
  };
}

// One alert per critical result, keyed by test, so re-entering the same critical value folds into it.
// Returns what happened, because the person entering the value must know if nobody will be told:
//   failed: the alert could not be created (the result is still saved), awaitingDoctor: the patient has no
//   assigned doctor yet, so the alert waits for one.
async function raiseCriticalLabAlerts(patientId, report) {
  const outcome = { critical: 0, failed: 0, awaitingDoctor: 0 };
  for (const result of report.results) {
    if (result.flag !== "CRITICAL_LOW" && result.flag !== "CRITICAL_HIGH") continue;
    outcome.critical += 1;
    const direction = result.flag === "CRITICAL_LOW" ? "low" : "high";
    const raised = await alertService.raise({
      type: "CRITICAL_LAB",
      severity: "CRITICAL",
      patientId,
      dedupeKey: result.testCode,
      message: `Critically ${direction} ${result.testName}: ${result.value} ${result.unit}`,
      sourceType: "labReport",
      sourceId: report.id,
    });
    if (!raised) outcome.failed += 1;
    else if (raised.awaitingDoctor) outcome.awaitingDoctor += 1;
  }
  return outcome;
}

// Flags every result against the registry, stores the report and raises critical alerts. Shared by manual
// entry and the OCR bridge so both paths are judged by the same rules.
async function persistLabReport(patient, enteredById, { reportDate, labName, notes, source, results: inputs }) {
  const codes = inputs.map((r) => String(r.testCode || "").trim().toUpperCase());
  const rangesByCode = await loadRanges(codes);
  const patientCtx = { gender: patient.gender, ageYears: ageInYears(patient.dateOfBirth, reportDate) };

  const results = inputs.map((r) => buildLabResult(r, rangesByCode, patientCtx));

  const report = await prisma.labReport.create({
    data: {
      patientId: patient.id,
      enteredById,
      reportDate,
      labName: labName || null,
      notes: notes || null,
      source,
      results: { create: results },
    },
    include: { results: { orderBy: { id: "asc" } } },
  });

  const summary = summarizeFlags(report.results);
  const alerts = await raiseCriticalLabAlerts(patient.id, report);
  logger.info("Lab report created", { reportId: report.id, patientId: patient.id, source, ...summary });
  return { ...report, summary, alerts };
}

async function createLabReport(user, payload) {
  const patient = await assertPatientAccess(user, payload.patientId, { write: true });
  if (!Array.isArray(payload.results) || payload.results.length === 0) {
    throw new ValidationError("A lab report needs at least one result");
  }

  return persistLabReport(patient, user.id, {
    reportDate: payload.reportDate ? new Date(payload.reportDate) : new Date(),
    labName: payload.labName,
    notes: payload.notes,
    source: "MANUAL",
    results: payload.results,
  });
}

async function listLabReports(user, patientId) {
  await assertPatientAccess(user, patientId);
  const reports = await prisma.labReport.findMany({
    where: { patientId: Number(patientId) },
    orderBy: { reportDate: "desc" },
    take: MAX_LIST_ROWS,
    include: { results: { orderBy: { id: "asc" } } },
  });
  return reports.map((report) => ({ ...report, summary: summarizeFlags(report.results) }));
}

async function getLabTrend(user, patientId, testCode) {
  await assertPatientAccess(user, patientId);
  const code = String(testCode || "").trim().toUpperCase();
  if (!code) throw new ValidationError("testCode is required");

  const rows = await prisma.labResult.findMany({
    where: { testCode: code, labReport: { patientId: Number(patientId) } },
    include: { labReport: { select: { reportDate: true } } },
    orderBy: { labReport: { reportDate: "asc" } },
  });

  return {
    testCode: code,
    testName: rows[0]?.testName || code,
    unit: rows[0]?.unit || "",
    points: rows.map((row) => ({
      date: row.labReport.reportDate,
      value: row.value,
      flag: row.flag,
      refLow: row.refLow,
      refHigh: row.refHigh,
    })),
  };
}

async function listReferenceRanges() {
  return prisma.referenceRange.findMany({
    orderBy: [{ category: "asc" }, { testCode: "asc" }, { sex: "asc" }],
  });
}

// ── Visits ────────────────────────────────────────────────────────────────────

async function createVisit(user, payload) {
  if (user.role !== "DOCTOR") throw new ForbiddenError("Only doctors can record visits");
  await assertPatientAccess(user, payload.patientId, { write: true });

  const visit = await prisma.visit.create({
    data: {
      patientId: Number(payload.patientId),
      doctorId: user.id,
      summary: String(payload.summary).trim(),
      plan: payload.plan ? String(payload.plan).trim() : null,
      visitDate: payload.visitDate ? new Date(payload.visitDate) : undefined,
    },
  });

  logger.info("Visit recorded", { visitId: visit.id, patientId: visit.patientId, doctorId: user.id });
  return visit;
}

async function listVisits(user, patientId) {
  await assertPatientAccess(user, patientId);
  return prisma.visit.findMany({
    where: { patientId: Number(patientId) },
    orderBy: { visitDate: "desc" },
    take: MAX_LIST_ROWS,
    include: { doctor: { select: { id: true, fullName: true } } },
  });
}

// ── Overview (one round trip for the patient timeline) ────────────────────────

async function getPatientOverview(user, patientId) {
  const [vitals, labReports, visits] = await Promise.all([
    listVitals(user, patientId),
    listLabReports(user, patientId),
    listVisits(user, patientId),
  ]);

  const abnormalResults = labReports
    .flatMap((report) =>
      report.results
        .filter((result) => isAbnormal(result.flag))
        .map((result) => ({ ...result, reportDate: report.reportDate })),
    )
    .slice(0, 50);

  return { vitals, labReports, visits, abnormalResults };
}

module.exports = {
  assertPatientAccess,
  recordVitals,
  listVitals,
  createLabReport,
  persistLabReport,
  listLabReports,
  getLabTrend,
  listReferenceRanges,
  createVisit,
  listVisits,
  getPatientOverview,
};
