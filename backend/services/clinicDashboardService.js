const prisma = require("../utils/prisma");
const { ageInYears } = require("../utils/labFlagging");
const { localToday } = require("../utils/localDay");
const { evaluateCareGaps } = require("../utils/careGaps");
const { buildTrajectories } = require("../utils/trajectoryMeasures");
const { careGapOverrides } = require("../utils/riskThresholds");
const { buildRow, aggregate, hideSmall, leaksRest, MIN_CELL } = require("../utils/clinicDashboard");
const { loadCareFacts } = require("./careFactsService");
const { getSettings } = require("./riskSettingsService");
const { activeByCondition } = require("./riskRecalibrationService");
const { performance } = require("./riskOutcomeService");

const MIN_ADULT_AGE = 18;
const DOCTOR_LIMIT = 500;
const CLINIC_LIMIT = 2000;

async function loadPatients(user, limit) {
  const rows = await prisma.patient.findMany({
    where: user.role === "DOCTOR" ? { assignedDoctorId: user.id } : {},
    orderBy: { id: "asc" },
    // identifiers and names are never selected: the dashboard needs dates of birth and sex only
    select: {
      id: true,
      dateOfBirth: true,
      gender: true,
      riskAssessments: { orderBy: { createdAt: "desc" }, take: 1, select: { topCategory: true } },
    },
    take: limit + 1,
  });
  return { patients: rows.slice(0, limit), truncated: rows.length > limit };
}

async function overdueFollowUps(patientIds, now, suppress) {
  if (patientIds.length === 0) return { followUps: { value: 0, suppressed: false }, patients: { value: 0, suppressed: false } };
  const groups = await prisma.followUp.groupBy({
    by: ["patientId"],
    where: { patientId: { in: patientIds }, status: "OPEN", dueDate: { lt: localToday(now) } },
    _count: { _all: true },
  });
  const total = groups.reduce((sum, g) => sum + g._count._all, 0);
  return { followUps: hideSmall(total, suppress), patients: hideSmall(groups.length, suppress) };
}

// The number of patients with an overdue follow-up, minus the total, is the number without one: hide it when that remainder is a small group.
function withRemainderRule(followUps, adultCount, suppress) {
  const patients = followUps.patients;
  if (!suppress || patients.suppressed || adultCount - patients.value >= MIN_CELL) return followUps;
  return { ...followUps, patients: { value: null, suppressed: true } };
}

// What Phase 4's shadow-mode tracking can say so far. Only counts and the plain status are repeated here, never a patient.
function performanceHeadline(report, suppress, adultCount) {
  return report.conditions.map((c) => {
    if (!c.supported) return { key: c.key, label: c.label, supported: false, reason: c.reason };
    // patients with a later result against all adults: the rest of the clinic must not be a small group either
    const n = suppress && leaksRest(adultCount, c.n) ? { value: null, suppressed: true } : hideSmall(c.n, suppress);
    return {
      key: c.key,
      label: c.label,
      supported: true,
      patientsWithFollowUp: n.value,
      suppressed: n.suppressed,
      status: c.metrics.status === "ok" ? "available" : "not_enough_data",
      message: c.metrics.status === "ok" ? "Discrimination and calibration are reported on the model performance panel." : "Not enough data yet.",
    };
  });
}

/**
 * Clinic overview. A doctor sees their own assigned patients; the system administrator sees the whole clinic as aggregates in which
 * groups of fewer than 5 patients are hidden. Neither answer contains a patient's name or identifier. Read-only; the queries are
 * batched (labs, vitals, profiles, follow-ups, assessments) so the cost does not grow with the number of patients.
 * @param {{id: number, role: string}} user
 */
async function dashboard(user, now = new Date()) {
  const suppress = user.role !== "DOCTOR";
  const limit = suppress ? CLINIC_LIMIT : DOCTOR_LIMIT;
  const { patients, truncated } = await loadPatients(user, limit);
  const adults = patients.filter((p) => ageInYears(p.dateOfBirth, now) >= MIN_ADULT_AGE);

  const [facts, settings, active, followUps, report] = await Promise.all([
    loadCareFacts(adults, now),
    getSettings(),
    activeByCondition(),
    overdueFollowUps(adults.map((p) => p.id), now, suppress),
    // the overview shows counts and a status only, so the (costly) bootstrap intervals are skipped
    performance(user, now, { headline: true }),
  ]);

  const rows = adults.map((patient) => {
    const patientFacts = facts.get(patient.id);
    const { measures } = buildTrajectories(patientFacts, now);
    const { gaps } = evaluateCareGaps(patientFacts, { now, trajectories: { measures }, overrides: careGapOverrides(settings) });
    return buildRow({ facts: patientFacts, latestAssessment: patient.riskAssessments[0] ?? null, gaps, measures, now });
  });

  return {
    asOf: now.toISOString(),
    scope: suppress ? "clinic" : "assigned",
    limit,
    truncated,
    excludedUnderAge: hideSmall(patients.length - adults.length, suppress),
    suppression: { applied: suppress, minimumGroup: MIN_CELL },
    settingsVersion: settings.version,
    ...aggregate(rows, { suppress }),
    overdueFollowUps: withRemainderRule(followUps, adults.length, suppress),
    modelPerformance: {
      followUpWindowDays: report.followUpWindowDays,
      conditions: performanceHeadline(report, suppress, adults.length),
      note: "Shadow-mode outcome tracking. It says 'not enough data yet' until enough patients have a later structured result; nothing is estimated.",
    },
    recalibration: {
      anyActive: Object.keys(active).length > 0,
      active: Object.entries(active).map(([condition, adjustment]) => ({ condition, kind: adjustment.kind })),
    },
    caveats: [
      "Rates use structured results only (HbA1c, blood pressure and lipid results, the risk profile's diabetes flag). Patients with diabetes recorded only as free text are not counted as diabetic.",
      "Blood pressure control is judged on the latest single reading, which is not a confirmed average.",
      "A patient with no result in the last 12 months is counted as 'no recent result' and never as controlled.",
      "Under the guideline targets used, these are descriptions of the records, not quality scores: the records may be incomplete.",
    ],
  };
}

module.exports = { dashboard };
