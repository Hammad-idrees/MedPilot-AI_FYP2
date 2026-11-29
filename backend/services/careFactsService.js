const prisma = require("../utils/prisma");
const { SEARCHED_YEARS } = require("../data/careGapRules");

// Longitudinal facts for trajectories and care gaps, read for many patients in three queries (labs, vitals,
// profiles) so a cohort of hundreds costs the same number of round trips as one patient.
// Only the last SEARCHED_YEARS of results are read: a check older than that is reported as not recorded.

const DAY_MS = 24 * 60 * 60 * 1000;
const LAB_CODES = ["CREAT", "HBA1C", "UACR", "LDL", "CHOL", "HDL"];

const byDate = (a, b) => new Date(a.date) - new Date(b.date);

const emptyFacts = (patient) => ({
  patient: { id: patient.id, dateOfBirth: patient.dateOfBirth, gender: patient.gender },
  profile: null,
  labs: Object.fromEntries(LAB_CODES.map((code) => [code, []])),
  bp: [],
  weight: [],
});

/**
 * @param {Array<{id: number, dateOfBirth: Date, gender: string}>} patients
 * @param {Date} now injected clock
 * @returns {Promise<Map<number, object>>} facts per patient id, series oldest first
 */
async function loadCareFacts(patients, now = new Date()) {
  const facts = new Map(patients.map((p) => [p.id, emptyFacts(p)]));
  if (patients.length === 0) return facts;

  const ids = patients.map((p) => p.id);
  const since = new Date(now.getTime() - SEARCHED_YEARS * 365.25 * DAY_MS);

  const [labRows, vitalRows, profiles] = await Promise.all([
    prisma.labResult.findMany({
      where: { testCode: { in: LAB_CODES }, labReport: { patientId: { in: ids }, reportDate: { gte: since, lte: now } } },
      select: { testCode: true, value: true, labReport: { select: { patientId: true, reportDate: true } } },
    }),
    prisma.vitals.findMany({
      where: { patientId: { in: ids }, recordedAt: { gte: since, lte: now }, OR: [{ systolicBp: { not: null } }, { weightKg: { not: null } }] },
      select: { patientId: true, recordedAt: true, systolicBp: true, diastolicBp: true, weightKg: true },
    }),
    prisma.riskProfile.findMany({ where: { patientId: { in: ids } }, select: { patientId: true, hasDiabetes: true } }),
  ]);

  for (const row of labRows) {
    facts.get(row.labReport.patientId)?.labs[row.testCode].push({ date: row.labReport.reportDate, value: row.value });
  }
  for (const row of vitalRows) {
    const target = facts.get(row.patientId);
    if (!target) continue;
    if (row.systolicBp != null) target.bp.push({ date: row.recordedAt, systolic: row.systolicBp, diastolic: row.diastolicBp });
    if (row.weightKg != null) target.weight.push({ date: row.recordedAt, value: row.weightKg });
  }
  for (const profile of profiles) {
    const target = facts.get(profile.patientId);
    if (target) target.profile = { hasDiabetes: profile.hasDiabetes };
  }

  return new Map(
    [...facts].map(([id, f]) => [
      id,
      {
        ...f,
        labs: Object.fromEntries(Object.entries(f.labs).map(([code, rows]) => [code, [...rows].sort(byDate)])),
        bp: [...f.bp].sort(byDate),
        weight: [...f.weight].sort(byDate),
      },
    ]),
  );
}

module.exports = { loadCareFacts };
