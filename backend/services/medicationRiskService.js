const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { egfrCkdEpi2021 } = require("../utils/guidelines");
const { ageInYears } = require("../utils/labFlagging");
const { buildMedicationRisks, crclSeries, RECENT_PRESCRIPTION_DAYS } = require("../utils/medicationRiskLinks");
const { loadAssignedPatient } = require("./riskPatientAccess");
const { loadCareFacts } = require("./careFactsService");

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_PRESCRIPTIONS = 50;

const isDrugEntry = (d) => d && typeof d === "object" && typeof d.drugName === "string" && d.drugName.trim();

/**
 * The stored drug list as an array of objects with a drug name. Anything else in the column is dropped, never guessed at, but it is
 * counted so the answer can say that something could not be read.
 */
function parseDrugs(text) {
  try {
    const parsed = JSON.parse(text || "[]");
    if (!Array.isArray(parsed)) return { drugs: [], unreadable: 1 };
    const drugs = parsed.filter(isDrugEntry);
    return { drugs, unreadable: parsed.length - drugs.length };
  } catch {
    // the error text is not logged: it can quote a piece of the stored prescription
    return { drugs: [], unreadable: 1 };
  }
}

async function recentPrescriptions(patientId, now) {
  const rows = await prisma.prescriptionRecord.findMany({
    where: { patientId, createdAt: { gte: new Date(now.getTime() - RECENT_PRESCRIPTION_DAYS * DAY_MS), lte: now } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: MAX_PRESCRIPTIONS + 1,
    select: { id: true, createdAt: true, drugs: true },
  });
  const truncated = rows.length > MAX_PRESCRIPTIONS;
  const parsed = rows.slice(0, MAX_PRESCRIPTIONS).map((row) => ({ id: row.id, createdAt: row.createdAt, ...parseDrugs(row.drugs) }));
  const unreadable = parsed.filter((p) => p.unreadable > 0);
  if (unreadable.length > 0) logger.warn("Stored prescriptions could not be fully read", { patientId, prescriptionIds: unreadable.map((p) => p.id) });
  return {
    prescriptions: parsed.map(({ id, createdAt, drugs }) => ({ id, createdAt, drugs })),
    unreadable: { prescriptions: unreadable.length, entries: unreadable.reduce((sum, p) => sum + p.unreadable, 0) },
    truncated,
  };
}

// The newest potassium with the laboratory's own flag against its reference range.
async function latestPotassium(patientId) {
  const row = await prisma.labResult.findFirst({
    where: { testCode: "K", labReport: { patientId } },
    orderBy: [{ labReport: { reportDate: "desc" } }, { id: "desc" }],
    select: { value: true, flag: true, labReport: { select: { reportDate: true } } },
  });
  return row ? { value: row.value, flag: row.flag, date: row.labReport.reportDate } : null;
}

const newest = (list) => list.reduce((best, item) => (!best || new Date(item.date) > new Date(best.date) ? item : best), null);

function latestEgfr(facts) {
  const last = newest(facts.labs.CREAT);
  if (!last) return null;
  const value = egfrCkdEpi2021({ creatinine: last.value, age: ageInYears(facts.patient.dateOfBirth, new Date(last.date)), gender: facts.patient.gender });
  return value == null ? null : { value, date: last.date };
}

/**
 * Medication review flags for one assigned adult patient: recent prescriptions matched with the curated drug database and
 * joined with structured results. Read-only. Wording is always "review"; nothing here decides about a drug.
 */
async function medicationRisks(doctorUserId, patientId, now = new Date()) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const [recent, potassium, facts] = await Promise.all([
    recentPrescriptions(patient.id, now),
    latestPotassium(patient.id),
    loadCareFacts([patient], now).then((map) => map.get(patient.id)),
  ]);

  const weightKg = newest(facts.weight)?.value ?? patient.weight ?? null;
  const result = buildMedicationRisks(
    {
      prescriptions: recent.prescriptions,
      crcl: crclSeries({ creatinine: facts.labs.CREAT, dateOfBirth: patient.dateOfBirth, gender: patient.gender, weightKg }),
      egfr: latestEgfr(facts),
      potassium,
      bp: facts.bp,
      hba1c: newest(facts.labs.HBA1C),
    },
    now,
  );
  return {
    patientId: patient.id,
    asOf: now.toISOString(),
    ...result,
    // what could not be read: a damaged stored drug list is reported, never treated as "no medicines"
    unreadable: recent.unreadable,
    prescriptionsTruncated: recent.truncated,
    maxPrescriptions: MAX_PRESCRIPTIONS,
  };
}

module.exports = { medicationRisks };
