const prisma = require("../utils/prisma");
const { ValidationError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { localToday } = require("../utils/localDay");
const { buildTrajectories } = require("../utils/trajectoryMeasures");
const { evaluateCareGaps } = require("../utils/careGaps");
const { triageScore, SCORING } = require("../utils/triage");
const { CARE_GAP_RULES } = require("../data/careGapRules");
const { loadAssignedPatient } = require("./riskPatientAccess");
const { loadCareFacts } = require("./careFactsService");
const followUpService = require("./followUpService");
const { COHORT_LIMIT, withSettingsFlag } = require("./riskAssessmentService");
const { getSettings } = require("./riskSettingsService");
const { careGapOverrides } = require("../utils/riskThresholds");

const MIN_ADULT_AGE = 18;
const FOLLOW_UP_DUE_IN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const CARE_GAP_SOURCE = "careGap";

async function loadFacts(patient, now) {
  const facts = await loadCareFacts([patient], now);
  return facts.get(patient.id);
}

/** Trajectories (slope, projection, time to thresholds, plain-language statements) for one assigned adult patient. */
async function trajectories(doctorUserId, patientId, now = new Date()) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const result = buildTrajectories(await loadFacts(patient, now), now);
  return { patientId: patient.id, asOf: now.toISOString(), ...result };
}

async function openFollowUpsByRule(patientId) {
  const rows = await prisma.followUp.findMany({
    where: { patientId, sourceType: CARE_GAP_SOURCE, status: "OPEN" },
    select: { id: true, sourceId: true, dueDate: true },
    orderBy: { id: "asc" },
  });
  return new Map(rows.map((row) => [row.sourceId, { id: row.id, dueDate: row.dueDate }]));
}

/** Care gaps for one assigned adult patient, each with the open follow-up that already covers it, if any. */
async function careGaps(doctorUserId, patientId, now = new Date()) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const [facts, settings] = await Promise.all([loadFacts(patient, now), getSettings()]);
  const { asOf, gaps } = evaluateCareGaps(facts, { now, overrides: careGapOverrides(settings) });
  const open = await openFollowUpsByRule(patient.id);
  return {
    patientId: patient.id,
    asOf,
    settingsVersion: settings.version,
    customIntervals: settings.careGapIntervals,
    gaps: gaps.map((gap) => ({ ...gap, openFollowUp: open.get(gap.code) ?? null })),
  };
}

// Two requests for the same patient and rule at once must not both create a follow-up. The check and the insert
// run one after the other per key inside this process. Across processes the database refuses the second insert (a partial
// unique index, migration 20261126120000_followup_one_open_care_gap) and createOnce returns the winner's follow-up.
const inFlight = new Map();
async function serialised(key, work) {
  while (inFlight.has(key)) await inFlight.get(key).catch(() => {});
  const running = work();
  inFlight.set(key, running);
  try {
    return await running;
  } finally {
    inFlight.delete(key);
  }
}

const taskText = (gap) => `Care gap: ${gap.label}. ${gap.why.split(". Applies because")[0]}`.slice(0, 500);

async function createOnce(doctorUserId, patient, gap, dueDate) {
  const existing = (await openFollowUpsByRule(patient.id)).get(gap.code);
  if (existing) return { created: false, followUp: { id: existing.id, dueDate: existing.dueDate, patientId: patient.id }, gap: gap.ruleId };
  let followUp;
  try {
    followUp = await followUpService.create(doctorUserId, {
      patientId: patient.id,
      task: taskText(gap),
      dueDate,
      sourceType: CARE_GAP_SOURCE,
      sourceId: gap.code,
    });
  } catch (error) {
    // Another process created the open follow-up for this patient and rule between our check and our insert.
    if (error?.code !== "P2002") throw error;
    const winner = (await openFollowUpsByRule(patient.id)).get(gap.code);
    if (!winner) throw error;
    return { created: false, followUp: { id: winner.id, dueDate: winner.dueDate, patientId: patient.id }, gap: gap.ruleId };
  }
  return { created: true, followUp: { id: followUp.id, dueDate: followUp.dueDate, patientId: patient.id }, gap: gap.ruleId };
}

/**
 * Creates a follow-up for a care gap the patient currently has. One open follow-up per patient and rule: asking
 * again returns the existing one (`created: false`). A check that is up to date is refused.
 * @param {{ruleId: string, dueDate?: string}} request dueDate defaults to a week from today
 */
async function createCareGapFollowUp(doctorUserId, patientId, { ruleId, dueDate }, now = new Date()) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  if (!CARE_GAP_RULES.some((rule) => rule.id === ruleId)) throw new ValidationError("Unknown care gap rule");

  const settings = await getSettings();
  const { gaps } = evaluateCareGaps(await loadFacts(patient, now), { now, overrides: careGapOverrides(settings) });
  const gap = gaps.find((g) => g.ruleId === ruleId);
  if (!gap || gap.status === "ok") throw new ValidationError("This check is not currently a care gap for this patient");

  const due = dueDate ?? new Date(localToday(now).getTime() + FOLLOW_UP_DUE_IN_DAYS * DAY_MS).toISOString().slice(0, 10);
  return serialised(`${patient.id}:${gap.code}`, () => createOnce(doctorUserId, patient, gap, due));
}

function patientTriage(patient, facts, now, settings) {
  const { measures } = buildTrajectories(facts, now);
  const { gaps } = evaluateCareGaps(facts, { now, trajectories: { measures }, overrides: careGapOverrides(settings) });
  const latest = patient.riskAssessments[0] ?? null;
  const { score, components } = triageScore({ topCategory: latest?.topCategory ?? null, gaps, measures });
  return {
    id: patient.id,
    fullName: patient.fullName,
    age: ageInYears(patient.dateOfBirth, now),
    gender: patient.gender,
    latest: latest ? { topCategory: latest.topCategory, createdAt: latest.createdAt, settingsChangedSince: withSettingsFlag(latest, settings.version).settingsChangedSince } : null,
    score,
    components,
    overdueGaps: gaps.filter((g) => g.status === "overdue").length,
    dueSoonGaps: gaps.filter((g) => g.status === "due_soon").length,
    adverseTrends: measures.filter((m) => m.adverse).map((m) => m.label),
  };
}

/**
 * The doctor's assigned adult patients ranked by a transparent priority score. Three batched queries for facts,
 * one for patients, however many patients there are. Bounded like the cohort list.
 */
async function triage(doctorUserId, now = new Date()) {
  const rows = await prisma.patient.findMany({
    where: { assignedDoctorId: doctorUserId },
    orderBy: { id: "asc" },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      riskAssessments: { orderBy: { createdAt: "desc" }, take: 1, select: { topCategory: true, createdAt: true, settingsVersion: true } },
    },
    take: COHORT_LIMIT + 1,
  });
  const truncated = rows.length > COHORT_LIMIT;
  const adults = rows.slice(0, COHORT_LIMIT).filter((p) => ageInYears(p.dateOfBirth, now) >= MIN_ADULT_AGE);
  const [facts, settings] = await Promise.all([loadCareFacts(adults, now), getSettings()]);

  // fullName is encrypted and cannot be sorted in SQL
  const patients = adults
    .map((patient) => patientTriage(patient, facts.get(patient.id), now, settings))
    .sort((a, b) => b.score - a.score || a.fullName.localeCompare(b.fullName));

  return { asOf: now.toISOString(), truncated, scoring: SCORING, settingsVersion: settings.version, patients };
}

// createOnce is exported so tests can race it without the in-process lock, as two server processes would.
module.exports = { trajectories, careGaps, createCareGapFollowUp, triage, createOnce };
