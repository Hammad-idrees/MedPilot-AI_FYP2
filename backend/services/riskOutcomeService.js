const prisma = require("../utils/prisma");
const { collectSamples, OUTCOME_TEST_CODES, UNSUPPORTED_REASON } = require("../utils/riskOutcomes");
const { summarisePerformance, CAVEATS } = require("../utils/riskPerformance");
const { bandFor } = require("../utils/riskThresholds");
const { CONDITIONS } = require("../utils/riskReport");
const { getSettings } = require("./riskSettingsService");

const DAY_MS = 24 * 60 * 60 * 1000;
const MODEL_CONDITIONS = ["diabetes", "heart", "kidney"];
const LAB_CODES = [...new Set(Object.values(OUTCOME_TEST_CODES).flat())];
// Assessments carry large stored JSON, so they are read (and reduced to the few numbers outcome tracking needs) this many patients at a time:
// the raw text of a whole clinic is never held at once.
const PATIENT_CHUNK = 250;

const labelOf = (key) => CONDITIONS.find((c) => c.key === key)?.label ?? key;

const safeParse = (text) => {
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
};

/** The fields of one stored assessment that outcome tracking needs. Damaged rows give null probabilities, never a guess. */
function toAssessment(row) {
  const results = safeParse(row.results);
  const inputs = safeParse(row.inputs);
  const byKey = Object.fromEntries((Array.isArray(results.conditions) ? results.conditions : []).map((c) => [c.key, c]));
  const known = inputs.publishedInputs?.hasDiabetes;
  const probabilityOf = (key) => (Number.isFinite(byKey[key]?.probability) ? byKey[key].probability : null);
  const rawOf = (key) => (Number.isFinite(byKey[key]?.rawProbability) ? byKey[key].rawProbability : probabilityOf(key));
  return {
    id: row.id,
    patientId: row.patientId,
    createdAt: row.createdAt,
    knownDiabetes: typeof known === "boolean" ? known : null,
    byCondition: Object.fromEntries(MODEL_CONDITIONS.map((key) => [key, { probability: probabilityOf(key), rawProbability: rawOf(key) }])),
  };
}

/**
 * Everything the outcome definitions need for the patients in scope. Three queries however many patients there are.
 * Only assessments at least `windowDays` old are read, because younger ones cannot be assessed yet.
 * @param {{doctorId?: number}} scope a doctor id limits it to that doctor's assigned patients; none means the whole clinic
 */
async function loadOutcomeContext(scope, now, windowDays, { chunkSize = PATIENT_CHUNK } = {}) {
  const cutoff = new Date(now.getTime() - windowDays * DAY_MS);
  const patientRows = await prisma.patient.findMany({
    where: { ...(scope.doctorId ? { assignedDoctorId: scope.doctorId } : {}), riskAssessments: { some: {} } },
    select: { id: true, dateOfBirth: true, gender: true },
  });
  const ids = patientRows.map((p) => p.id);
  if (ids.length === 0) return { assessments: [], patients: new Map(), labsByPatient: new Map(), now, windowDays };

  const assessments = [];
  const labsByPatient = new Map();
  for (let start = 0; start < ids.length; start += chunkSize) {
    const chunk = ids.slice(start, start + chunkSize);
    const [assessmentRows, labRows] = await Promise.all([
      prisma.riskAssessment.findMany({
        where: { patientId: { in: chunk }, createdAt: { lte: cutoff } },
        select: { id: true, patientId: true, createdAt: true, results: true, inputs: true },
      }),
      prisma.labResult.findMany({
        where: { testCode: { in: LAB_CODES }, labReport: { patientId: { in: chunk } } },
        select: { testCode: true, value: true, labReport: { select: { patientId: true, reportDate: true } } },
      }),
    ]);
    // reduced at once: the large stored JSON of this chunk can be freed before the next one is read
    for (const row of assessmentRows) assessments.push(toAssessment(row));
    for (const row of labRows) {
      const list = labsByPatient.get(row.labReport.patientId) ?? [];
      list.push({ code: row.testCode, value: row.value, date: row.labReport.reportDate });
      labsByPatient.set(row.labReport.patientId, list);
    }
  }
  return {
    assessments,
    patients: new Map(patientRows.map((p) => [p.id, { dateOfBirth: p.dateOfBirth, gender: p.gender }])),
    labsByPatient,
    now,
    windowDays,
  };
}

/** Outcome samples for one condition from an already loaded context. */
function samplesFor(condition, context) {
  const rows = context.assessments.map((a) => ({ id: a.id, patientId: a.patientId, createdAt: a.createdAt, knownDiabetes: a.knownDiabetes, ...a.byCondition[condition] }));
  return collectSamples(condition, rows, context);
}

/** Samples for one condition at the current follow-up window (used by the recalibration proposal). */
async function loadSamples(condition, scope, now = new Date()) {
  const settings = await getSettings();
  const context = await loadOutcomeContext(scope, now, settings.followUpWindowDays);
  return { settings, ...samplesFor(condition, context) };
}

function conditionPerformance(condition, context, settings, { inference = true } = {}) {
  const collected = samplesFor(condition, context);
  const base = { key: condition, label: labelOf(condition) };
  if (!collected.supported) return { ...base, supported: false, reason: collected.reason, counts: collected.counts };
  return { ...base, supported: true, counts: collected.counts, ...summarisePerformance(collected.samples, { band: bandFor(settings.bands, condition), inference }) };
}

const DEFINITIONS = {
  diabetes: "Later abnormal result: a later HbA1c of 6.5% or more or a fasting glucose of 126 mg/dL or more; no later abnormal result when later results exist and neither reaches it. A repeat abnormal result means at least two abnormal later results. A single abnormal test is not a diagnosis.",
  kidney: "Later abnormal result: a later eGFR under 60 (CKD-EPI 2021, from creatinine) or a UACR of 30 mg/g or more; no later abnormal result when later results exist and neither reaches it. A repeat abnormal result means two abnormal later results at least 90 days apart. A single abnormal test is not a diagnosis (a low eGFR may be acute kidney injury).",
  heart: UNSUPPORTED_REASON.heart,
};

/**
 * Shadow-mode performance: the model's scores against what later structured results in the same record showed.
 * A doctor sees only assigned patients; an administrator sees the whole clinic. No patient is identified in the answer.
 * `headline: true` is for the clinic overview, which prints only the patient counts and whether metrics are reportable: the status is
 * the same, but the bootstrap intervals and fitted lines (most of the cost) are not computed and `metrics` carries no figures.
 * @param {{id: number, role: string}} user
 * @param {Date} now
 * @param {{headline?: boolean}} options
 */
async function performance(user, now = new Date(), { headline = false } = {}) {
  const settings = await getSettings();
  const scope = user.role === "DOCTOR" ? { doctorId: user.id } : {};
  const context = await loadOutcomeContext(scope, now, settings.followUpWindowDays);
  return {
    asOf: now.toISOString(),
    scope: scope.doctorId ? "assigned" : "clinic",
    followUpWindowDays: settings.followUpWindowDays,
    settingsVersion: settings.version,
    conditions: MODEL_CONDITIONS.map((condition) => ({ ...conditionPerformance(condition, context, settings, { inference: !headline }), definition: DEFINITIONS[condition] })),
    caveats: CAVEATS,
  };
}

module.exports = { performance, loadSamples, loadOutcomeContext, samplesFor, toAssessment };
