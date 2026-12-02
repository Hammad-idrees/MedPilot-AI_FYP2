const { CONDITIONS, buildConditions } = require("../utils/riskReport");
const { computePublishedScores } = require("../utils/publishedScores");
const { evaluateCareGaps } = require("../utils/careGaps");
const { careGapOverrides } = require("../utils/riskThresholds");
const nbt = require("../utils/nextBestTest");
const { buildInputs } = require("./riskInputService");
const { loadAssignedPatient } = require("./riskPatientAccess");
const { loadCareFacts } = require("./careFactsService");
const { getSettings } = require("./riskSettingsService");
const { activeByCondition } = require("./riskRecalibrationService");
const { scoreWithEngine, runGuidelines } = require("./riskAssessmentService");

const MODEL_CONDITIONS = CONDITIONS.filter((c) => c.ml).map((c) => c.key);

/** The category a doctor would see for each model condition, and its probability, for one engine answer. */
function viewOf(engineData, built, publishedScores, settings) {
  const conditions = buildConditions({
    mlResults: engineData.results,
    guidelines: runGuidelines(built),
    publishedScores,
    bands: settings.bands,
  });
  const byKey = new Map(conditions.map((c) => [c.key, c]));
  const entries = MODEL_CONDITIONS.map((key) => [key, byKey.get(key)]);
  return {
    categories: Object.fromEntries(entries.map(([key, c]) => [key, c?.category ?? "unknown"])),
    probabilities: Object.fromEntries(entries.map(([key, c]) => [key, c?.probability ?? null])),
  };
}

/** Re-scores the model with a low and a high value for each selected input, all in parallel, and attaches what moved. */
async function runScenarios({ items, selected, built, baselineView, publishedScores, settings, active }) {
  const jobs = selected.flatMap((key) => nbt.scenarioValues(key).map((value, side) => ({ key, side, value })));
  const answers = await Promise.all(jobs.map((job) => scoreWithEngine(nbt.scenarioFeatures(built.features, job.key, job.value), active)));

  const views = new Map(); // key -> [low view | null, high view | null]
  jobs.forEach((job, index) => {
    const answer = answers[index];
    const view = answer.available ? viewOf(answer.data, built, publishedScores, settings) : null;
    views.set(job.key, Object.assign(views.get(job.key) ?? [null, null], { [job.side]: view }));
  });

  let failed = 0;
  const tested = items.map((item) => {
    const pair = views.get(item.key);
    if (!pair) return item;
    if (!pair[0] || !pair[1]) {
      failed += 1;
      return item;
    }
    const sensitivity = nbt.summariseSensitivity({ item, baseline: baselineView, low: pair[0], high: pair[1] });
    return { ...item, ...sensitivity };
  });
  return { items: tested, scenariosFailed: failed };
}

/**
 * Next-best-test for one assigned adult patient: which missing or stale inputs block or blur a result, ranked by how much
 * each could change the picture. Read-only; no assessment is stored and no alert is raised. Like what-if, it has no throttle,
 * and it makes at most MAX_ENGINE_CALLS calls to the model service per request.
 */
async function nextTests(doctorUserId, patientId, now = new Date()) {
  const patient = await loadAssignedPatient(doctorUserId, patientId);
  const [built, facts, settings, active] = await Promise.all([
    buildInputs(patient),
    loadCareFacts([patient], now).then((map) => map.get(patient.id)),
    getSettings(),
    activeByCondition(),
  ]);
  const publishedScores = computePublishedScores(built.publishedInputs);
  const { gaps } = evaluateCareGaps(facts, { now, overrides: careGapOverrides(settings) });
  const baseline = await scoreWithEngine(built.features, active);

  const candidates = nbt.mergeItems([
    nbt.modelItems({ features: built.features, provenance: built.provenance, engineResults: baseline.available ? baseline.data.results : null, now }),
    nbt.publishedItems(publishedScores),
    nbt.careGapItems(gaps),
  ]);

  let items = candidates;
  let scenariosFailed = 0;
  let notTested = 0;
  if (baseline.available) {
    const selected = nbt.selectForTesting(candidates);
    const baselineView = viewOf(baseline.data, built, publishedScores, settings);
    ({ items, scenariosFailed } = await runScenarios({ items: candidates, selected, built, baselineView, publishedScores, settings, active }));
    notTested = nbt.testableKeys(candidates).length - selected.length;
  }

  return {
    patientId: patient.id,
    asOf: now.toISOString(),
    engineAvailable: baseline.available,
    engineReason: baseline.available ? null : baseline.reason,
    engineCallLimit: nbt.MAX_ENGINE_CALLS,
    testedInputs: baseline.available ? new Set(items.filter((i) => i.expectedRange).map((i) => i.key)).size : 0,
    notTested,
    scenariosFailed,
    settingsVersion: settings.version,
    items: nbt.rankItems(items),
    disclaimer: nbt.DISCLAIMER,
  };
}

module.exports = { nextTests };
