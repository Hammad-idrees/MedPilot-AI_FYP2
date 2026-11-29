const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { AppError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { classifyBloodPressure, classifyGlycaemia, classifyKidney, classifyLipids } = require("../utils/guidelines");
const { CONDITIONS, buildConditions, topCategory, probabilityCategory } = require("../utils/riskReport");
const { sanitizeCards, sanitizeEngineResponse } = require("../utils/engineResponse");
const { buildInputs, loadRecord } = require("./riskInputService");
const { loadAssignedPatient } = require("./riskPatientAccess");
const { computePublishedScores, withInputAges, STALE_AFTER_DAYS } = require("../utils/publishedScores");
const { applyRecalibrations } = require("../utils/riskAdjustment");
const { bandFor } = require("../utils/riskThresholds");
const { getSettings } = require("./riskSettingsService");
const { activeByCondition } = require("./riskRecalibrationService");
const alertService = require("./alertService");

const ENGINE_TIMEOUT_MS = 15_000;
const HISTORY_LIMIT = 20;
const COHORT_LIMIT = 500;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_ENGINE_DETAIL = 200;
const DEFAULT_MIN_INTERVAL_MS = 5_000;
const DEFAULT_MAX_STORED = 50;
const CATEGORY_ORDER = { high: 0, medium: 1, low: 2, unknown: 3 };

const DISCLAIMER =
  "Scores show how closely this patient's measurements resemble patients with each condition in public " +
  "training datasets. They are not a forecast, were not validated on local patients, and support rather than replace clinical judgement.";

const intFromEnv = (name, fallback) => {
  const n = Number.parseInt(process.env[name], 10);
  return Number.isInteger(n) && n >= 0 ? n : fallback;
};

// Read on every call so they can be tuned without a restart in tests. Nothing is throttled under NODE_ENV=test
// unless a test sets RISK_ASSESS_MIN_INTERVAL_MS, so ordinary suites can assess the same patient repeatedly.
const minIntervalMs = () =>
  process.env.NODE_ENV === "test" && process.env.RISK_ASSESS_MIN_INTERVAL_MS === undefined
    ? 0
    : intFromEnv("RISK_ASSESS_MIN_INTERVAL_MS", DEFAULT_MIN_INTERVAL_MS);
const maxStored = () => Math.max(1, intFromEnv("RISK_ASSESS_MAX_STORED", DEFAULT_MAX_STORED));

// One assessment per patient every few seconds, whoever asks: it stops a loop or a double click from filling
// the history and hammering the model service. Judged on stored data, so it holds across server processes.
async function enforceThrottle(patientId) {
  const interval = minIntervalMs();
  if (interval === 0) return;
  const latest = await prisma.riskAssessment.findFirst({ where: { patientId }, orderBy: { createdAt: "desc" }, select: { createdAt: true } });
  const elapsed = latest ? Date.now() - latest.createdAt.getTime() : Infinity;
  if (elapsed < interval) {
    const seconds = Math.ceil((interval - elapsed) / 1000);
    throw new AppError(`Wait ${seconds} second${seconds === 1 ? "" : "s"} before running another assessment for this patient.`, 429);
  }
}

// Keeps the newest `maxStored()` assessments of one patient. The history screen only shows the latest 20.
async function pruneOldAssessments(patientId) {
  const stale = await prisma.riskAssessment.findMany({
    where: { patientId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    skip: maxStored(),
    select: { id: true },
  });
  if (stale.length > 0) await prisma.riskAssessment.deleteMany({ where: { id: { in: stale.map((row) => row.id) } } });
}

const engineUrl = () => (process.env.RISK_ENGINE_URL || "").replace(/\/$/, "");

// Shared secret the model service expects (its ENGINE_API_KEY). Read per call and never logged or returned.
const engineHeaders = () => ({
  "Content-Type": "application/json",
  ...(process.env.RISK_ENGINE_API_KEY ? { "X-Engine-Key": process.env.RISK_ENGINE_API_KEY } : {}),
});

// Calls the model service. Any failure degrades the assessment to guidelines only, including the
// service rejecting values as out of range: those are exactly the values the guideline rules must still judge.
async function callEngine(path, { method = "GET", body } = {}) {
  const base = engineUrl();
  if (!base) return { available: false, reason: "RISK_ENGINE_URL is not configured" };

  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: engineHeaders(),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(ENGINE_TIMEOUT_MS),
    });
    if (response.status === 422) {
      const detail = await response.json().then((d) => d?.detail).catch(() => null);
      const reason = typeof detail === "string" ? `: ${detail.slice(0, MAX_ENGINE_DETAIL)}` : "";
      return { available: false, reason: `The risk engine could not score these values${reason}` };
    }
    if (!response.ok) return { available: false, reason: `The risk engine responded with status ${response.status}` };
    return { available: true, data: await response.json() };
  } catch (error) {
    logger.warn("Risk engine call failed", { path, message: error.message });
    return { available: false, reason: error.name === "TimeoutError" ? "The risk engine timed out" : "The risk engine is unreachable" };
  }
}

function runGuidelines({ guidelineInputs, guidelineDates }) {
  const results = {
    bloodPressure: classifyBloodPressure(guidelineInputs.bloodPressure),
    glycaemia: classifyGlycaemia(guidelineInputs.glycaemia),
    lipids: classifyLipids(guidelineInputs.lipids),
    kidney: classifyKidney(guidelineInputs.kidney),
  };

  // Say when each result was measured and flag old data, so a years-old value is not read as current.
  const now = Date.now();
  return Object.fromEntries(
    Object.entries(results).map(([key, result]) => {
      const measuredOn = guidelineDates[key];
      if (!result || !measuredOn) return [key, result];
      return [key, { ...result, measuredOn, stale: (now - new Date(measuredOn)) / MS_PER_DAY > STALE_AFTER_DAYS }];
    }),
  );
}

// The published scores (IDRS, KFRE, PCE, FINDRISC) for a built record, each with the dates of its inputs and a stale flag. Shared by assessments and the
// no-assessment preview so both always say the same thing.
const publishedScoresFor = (built, now = new Date()) =>
  withInputAges(computePublishedScores(built.publishedInputs), { dates: built.publishedInputDates, profileDate: built.profileDate }, now);

async function getInputs(doctorUserId, patientId) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const { features, provenance, heightCm, weightKg, extraLabs } = await buildInputs(patient);
  return { patient: { id: patient.id, fullName: patient.fullName }, features, provenance, heightCm, weightKg, extraLabs };
}

// Scores with the model service and applies any ACTIVE local recalibration to the model probabilities (and only those).
async function scoreWithEngine(features, active = {}) {
  const engine = await callEngine("/predict/risk", { method: "POST", body: { features } });
  if (!engine.available) return engine;

  const clean = sanitizeEngineResponse(engine.data);
  if (!clean) return { available: false, reason: "The risk engine returned an unexpected response" };
  return { available: true, data: { ...clean, results: applyRecalibrations(clean.results, active) } };
}

const WHAT_IF_DISCLAIMER =
  "Illustrative only. This re-scores the same model with the values you changed, to show how sensitive the score is to them. " +
  "It is not a forecast and not a prediction of what a treatment would do for this patient.";

// Compares the patient's record as it is with the same record after the doctor's changes. Nothing is saved and
// no alert is raised: it is a look at how the model reacts, never a result for the patient's record.
async function whatIf(doctorUserId, patientId, changes) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  // One read of the record serves both sides, and the risk profile and UACR (which only the published scores use) are not read at all.
  const [record, settings, active] = await Promise.all([loadRecord(patient, { published: false }), getSettings(), activeByCondition()]);
  const [base, scenario] = await Promise.all([buildInputs(patient, {}, { record }), buildInputs(patient, changes, { record })]);

  const unchanged = Object.keys(changes).filter((key) => (key === "heightCm" ? base.heightCm === scenario.heightCm : base.features[key] === scenario.features[key]));
  // Both sides use the same bands and the same local adjustment, so the comparison is like for like.
  const [before, after] = await Promise.all([scoreWithEngine(base.features, active), scoreWithEngine(scenario.features, active)]);

  const unavailable = !before.available ? before : !after.available ? after : null;
  if (unavailable) {
    return { available: false, reason: unavailable.reason, changes, unchanged, conditions: [], illustrative: true, disclaimer: WHAT_IF_DISCLAIMER };
  }

  const afterByCondition = new Map(after.data.results.filter((r) => r.status === "ok").map((r) => [r.condition, r]));
  const conditions = before.data.results
    .filter((r) => r.status === "ok" && afterByCondition.has(r.condition))
    .map((r) => {
      const next = afterByCondition.get(r.condition);
      const band = bandFor(settings.bands, r.condition);
      return {
        key: r.condition,
        label: CONDITIONS.find((c) => c.ml === r.condition)?.label ?? r.condition,
        before: r.probability,
        after: next.probability,
        delta: Math.round((next.probability - r.probability) * 1e6) / 1e6,
        beforeCategory: probabilityCategory(r.probability, band),
        afterCategory: probabilityCategory(next.probability, band),
        thresholds: { mediumFrom: band.mediumFrom, highFrom: band.highFrom },
        ...(r.locallyAdjusted ? { locallyAdjusted: true, rawBefore: r.rawProbability, rawAfter: next.rawProbability, recalibrationId: r.recalibration.id } : {}),
      };
    });

  return {
    available: true,
    modelVersion: after.data.modelVersion,
    settingsVersion: settings.version,
    changes,
    unchanged,
    conditions,
    illustrative: true,
    disclaimer: WHAT_IF_DISCLAIMER,
  };
}

/**
 * The published scores (IDRS, KFRE, PCE, FINDRISC) from the current record and risk profile, for the data-input step before any assessment. It does not call the
 * model engine, saves nothing and raises no alert. The scores are the same ones an assessment would store (same inputs, same stale flags).
 */
async function publishedScores(doctorUserId, patientId, now = new Date()) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const built = await buildInputs(patient);
  return {
    asOf: now.toISOString(),
    saved: false,
    publishedInputs: built.publishedInputs,
    publishedScores: publishedScoresFor(built, now),
    note: "Calculated from the current record and risk profile. Nothing was saved and no model was run.",
  };
}

async function assess(doctorUserId, patientId, overrides = {}) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  await enforceThrottle(patient.id);
  const [built, settings, active] = await Promise.all([buildInputs(patient, overrides), getSettings(), activeByCondition()]);

  const engine = await scoreWithEngine(built.features, active);
  const publishedScores = publishedScoresFor(built);
  const conditions = buildConditions({
    mlResults: engine.available ? engine.data.results : [],
    mlUnavailableReason: engine.available ? null : engine.reason,
    guidelines: runGuidelines(built),
    publishedScores,
    bands: settings.bands,
  });

  const assessment = {
    patientId: patient.id,
    mlAvailable: engine.available,
    mlError: engine.available ? null : engine.reason,
    modelVersion: engine.available ? engine.data.modelVersion : null,
    topCategory: topCategory(conditions),
    conditions,
    publishedScores,
    // What this result was judged against, so the history stays readable after settings change.
    settings: { version: settings.version, bands: settings.bands },
    recalibrations: engine.available
      ? engine.data.results.filter((r) => r.locallyAdjusted).map((r) => ({ condition: r.condition, id: r.recalibration.id }))
      : [],
    disclaimer: DISCLAIMER,
  };
  const inputs = {
    features: { ...built.features, ...(built.heightCm ? { heightCm: built.heightCm } : {}) },
    provenance: built.provenance,
    overrides,
    // what the published scores were calculated from, so a stored result can be checked later
    publishedInputs: built.publishedInputs,
  };

  const saved = await prisma.riskAssessment.create({
    data: {
      patientId: patient.id,
      // the responsible doctor owns the record; a nurse who ran it is kept in performedById
      doctorId: patient.assignedDoctorId,
      performedById: patient.assignedDoctorId === doctorUserId ? null : doctorUserId,
      inputs: JSON.stringify(inputs),
      results: JSON.stringify(assessment),
      modelVersion: assessment.modelVersion,
      topCategory: assessment.topCategory,
      settingsVersion: settings.version,
    },
  });

  await pruneOldAssessments(patient.id);

  for (const condition of conditions.filter((c) => c.category === "high")) {
    const pct = Number.isFinite(condition.probability) ? ` (${Math.round(condition.probability * 100)}%)` : "";
    await alertService.raise({
      type: "HIGH_RISK",
      severity: "WARNING",
      patientId: patient.id,
      recipientId: patient.assignedDoctorId,
      dedupeKey: condition.key,
      message: `High risk: ${condition.label}${pct}`,
      sourceType: "riskAssessment",
      sourceId: saved.id,
    });
  }

  logger.info("Risk assessment saved", { assessmentId: saved.id, patientId: patient.id, doctorUserId, doctorId: patient.assignedDoctorId, topCategory: assessment.topCategory });
  return { id: saved.id, createdAt: saved.createdAt, inputs, ...assessment };
}

const safeParse = (text, fallback) => {
  try {
    return text ? JSON.parse(text) : fallback;
  } catch {
    return fallback;
  }
};

const summarise = (row) => {
  const results = safeParse(row.results, {});
  return {
    id: row.id,
    createdAt: row.createdAt,
    topCategory: row.topCategory,
    modelVersion: row.modelVersion,
    settingsVersion: row.settingsVersion ?? 0,
    mlAvailable: results.mlAvailable ?? false,
    conditions: (Array.isArray(results.conditions) ? results.conditions : []).map(({ key, label, category, probability, locallyAdjusted, rawProbability }) => ({
      key,
      label,
      category,
      probability,
      ...(locallyAdjusted ? { locallyAdjusted: true, rawProbability } : {}),
    })),
  };
};

async function history(doctorUserId, patientId) {
  await loadAssignedPatient(doctorUserId, patientId);
  const rows = await prisma.riskAssessment.findMany({ where: { patientId: Number(patientId) }, orderBy: { createdAt: "desc" }, take: HISTORY_LIMIT });
  return rows.map(summarise);
}

// The stored category was judged under the settings in force when the assessment was made. It is not recomputed on read;
// this flag says the settings changed since, so the doctor knows to run a fresh assessment.
const withSettingsFlag = (latest, currentVersion) => ({
  ...latest,
  settingsVersion: latest.settingsVersion ?? 0,
  settingsChangedSince: (latest.settingsVersion ?? 0) !== currentVersion,
});

// Assigned patients ordered from highest to lowest latest risk; patients never assessed come last.
// Only the columns the list needs are read, so the large stored JSON is not loaded for every patient.
async function cohort(doctorUserId) {
  const { version } = await getSettings();
  const patients = await prisma.patient.findMany({
    where: { assignedDoctorId: doctorUserId },
    // fullName is encrypted and cannot be sorted in SQL; the list is ordered in code below
    orderBy: { id: "asc" },
    select: {
      id: true,
      fullName: true,
      dateOfBirth: true,
      gender: true,
      riskAssessments: { orderBy: { createdAt: "desc" }, take: 1, select: { id: true, topCategory: true, createdAt: true, modelVersion: true, settingsVersion: true } },
    },
    take: COHORT_LIMIT,
  });

  return patients
    .map(({ riskAssessments, ...patient }) => ({
      ...patient,
      age: ageInYears(patient.dateOfBirth),
      latest: riskAssessments[0] ? withSettingsFlag(riskAssessments[0], version) : null,
    }))
    .sort((a, b) => {
      const rank = (p) => CATEGORY_ORDER[p.latest?.topCategory ?? "unknown"] + (p.latest ? 0 : 0.5);
      return rank(a) - rank(b) || a.fullName.localeCompare(b.fullName);
    });
}

async function modelCards() {
  const engine = await callEngine("/risk/cards");
  if (!engine.available) return { available: false, reason: engine.reason, cards: {} };
  const cards = sanitizeCards(engine.data);
  return cards ? { available: true, cards } : { available: false, reason: "The risk engine returned an unexpected response", cards: {} };
}

module.exports = { whatIf, getInputs, publishedScores, publishedScoresFor, assess, history, cohort, modelCards, withSettingsFlag, scoreWithEngine, runGuidelines, COHORT_LIMIT };
