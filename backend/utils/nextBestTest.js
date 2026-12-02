// "What data would change this most": which missing or stale inputs block or blur a result, ranked.
// Pure functions. The engine calls and the clock live in services/nextBestTestService.js.
//
// This is a sensitivity analysis of the risk model, not a forecast: it re-scores the same model with a low and a high
// plausible value for one missing input to show how far the answer could move. Nothing is saved, no alert is raised.

const { MEASURABLE_INPUTS, MODEL_INPUTS, PUBLISHED_LAB_CODES, CARE_GAP_INPUT, CARE_GAP_ACTION } = require("../data/nextBestTestInputs");
const { PROFILE_FIELDS } = require("./riskProfile");

const DAY_MS = 24 * 60 * 60 * 1000;
// Same as the age at which riskAssessmentService calls a guideline input stale.
const STALE_AFTER_DAYS = 365;
const MAX_ENGINE_CALLS = 12;
// one call for the record as it is, then a low and a high scenario per input
const MAX_TESTED_INPUTS = Math.floor((MAX_ENGINE_CALLS - 1) / 2);

const CONDITION_LABELS = { diabetes: "Type 2 diabetes", heart: "Heart disease", kidney: "Chronic kidney disease" };
const PRIORITY_ORDER = ["unblocks", "could_change", "overdue", "stale", "minor"];

const DISCLAIMER =
  "This is a sensitivity analysis of the risk model, not a forecast. It re-scores the same model with a low and a high plausible value " +
  "for one missing input to show how far the score could move; it does not predict what a test would show. Ranges describe typical US adults " +
  "(5th to 95th percentile), so a real result outside them is possible. It does not change the patient's record.";

const modelBlock = (condition, effect) => ({ id: condition, name: `${CONDITION_LABELS[condition] ?? condition} model`, effect });
const unique = (items) => [...new Set(items)];

function blankItem(key, fields) {
  return { key, kinds: [], blocks: [], couldChangeCategory: null, expectedRange: null, ...fields };
}

function addTo(map, key, fields) {
  const item = map.get(key) ?? blankItem(key, {});
  map.set(key, { ...item, ...fields(item) });
}

/** Model inputs that are missing (the model estimated them or could not run) or stale. Engine results null = service down. */
function modelItems({ features, provenance, engineResults, now }) {
  const items = new Map();
  const missing = []; // [key, condition, effect]

  if (engineResults) {
    for (const result of engineResults) {
      if (result.status === "ok") {
        (result.imputedInputs ?? []).forEach((i) => missing.push([i.feature, result.condition, "estimated"]));
      } else if (result.status === "insufficient_data") {
        (MODEL_INPUTS[result.condition] ?? []).filter((key) => features[key] == null).forEach((key) => missing.push([key, result.condition, "not_calculated"]));
      }
    }
  } else {
    // The service did not answer: name what is missing from the record; the effect is not known.
    for (const [condition, keys] of Object.entries(MODEL_INPUTS)) {
      keys.filter((key) => features[key] == null).forEach((key) => missing.push([key, condition, "missing_input"]));
    }
  }

  for (const [key, condition, effect] of missing) {
    if (!MEASURABLE_INPUTS[key]) continue;
    addTo(items, key, (item) => ({ blocks: [...item.blocks, modelBlock(condition, effect)], missing: true }));
  }

  for (const key of Object.keys(MEASURABLE_INPUTS)) {
    const date = provenance?.[key]?.date;
    if (features[key] == null || !date || (now - new Date(date)) / DAY_MS <= STALE_AFTER_DAYS) continue;
    const conditions = Object.entries(MODEL_INPUTS).filter(([, keys]) => keys.includes(key)).map(([c]) => c);
    addTo(items, key, (item) => ({ blocks: [...item.blocks, ...conditions.map((c) => modelBlock(c, "stale"))], lastMeasured: date }));
  }

  return [...items.values()].map((item) => finishModelItem(item));
}

function finishModelItem(item) {
  const input = MEASURABLE_INPUTS[item.key];
  return {
    ...blankItem(item.key, { kind: "model", kinds: ["model"], label: input.label, unit: input.unit, where: input.where, target: input.target, labCode: input.labCode ?? null }),
    blocks: item.blocks,
    missing: item.missing === true,
    lastMeasured: item.lastMeasured ?? null,
  };
}

const publishedTarget = (name) => (PROFILE_FIELDS.includes(name) ? "profile" : name in PUBLISHED_LAB_CODES ? "lab" : name === "systolicBp" ? "vitals" : "patient");

/** Inputs a published score (IDRS, KFRE, PCE) needs and does not have. */
function publishedItems(publishedScores) {
  const byName = new Map();
  for (const score of publishedScores) {
    if (score.status !== "insufficient_data") continue;
    for (const input of score.missingInputs ?? []) {
      const entry = byName.get(input.name) ?? { input, blocks: [] };
      byName.set(input.name, { ...entry, blocks: [...entry.blocks, { id: score.id, name: score.name, effect: "not_calculated" }] });
    }
  }
  return [...byName].map(([key, { input, blocks }]) =>
    blankItem(key, { kind: "published", kinds: ["published"], label: input.label, unit: null, where: input.where, target: publishedTarget(key), labCode: PUBLISHED_LAB_CODES[key] ?? null, blocks, missing: true, lastMeasured: null }),
  );
}

/** Overdue care gaps (a gap that is only due soon, or whose status is unknown, is not listed). */
function careGapItems(gaps) {
  return gaps
    .filter((gap) => gap.status === "overdue")
    .map((gap) => {
      const action = CARE_GAP_ACTION[gap.ruleId] ?? { where: "Record the result", target: "patient" };
      return blankItem(`gap:${gap.ruleId}`, {
        kind: "care_gap",
        kinds: ["care_gap"],
        label: gap.label,
        unit: null,
        where: action.where,
        target: action.target,
        labCode: action.labCode ?? null,
        blocks: [{ id: gap.ruleId, name: `${gap.label} check`, effect: "overdue" }],
        missing: gap.lastDone == null,
        lastMeasured: gap.lastDone,
        gapWhy: gap.why,
        mergeInto: CARE_GAP_INPUT[gap.ruleId] ?? null,
      });
    });
}

const KIND_PRECEDENCE = ["model", "published", "care_gap"];

/** One line per input: items that ask for the same measurement are merged and keep every reason. */
function mergeItems(groups) {
  const merged = new Map();
  const place = (item) => {
    const key = item.mergeInto && merged.has(item.mergeInto) ? item.mergeInto : item.key;
    const existing = merged.get(key);
    if (!existing) return merged.set(key, item);
    const kinds = unique([...existing.kinds, ...item.kinds]).sort((a, b) => KIND_PRECEDENCE.indexOf(a) - KIND_PRECEDENCE.indexOf(b));
    merged.set(key, {
      ...existing,
      kind: kinds[0],
      kinds,
      blocks: [...existing.blocks, ...item.blocks],
      missing: existing.missing || item.missing,
      lastMeasured: existing.lastMeasured ?? item.lastMeasured,
      gapWhy: existing.gapWhy ?? item.gapWhy,
    });
  };
  // inputs first, so a care gap can find the input it belongs to
  groups.flat().filter((i) => !i.mergeInto).forEach(place);
  groups.flat().filter((i) => i.mergeInto).forEach(place);
  return [...merged.values()];
}

const affectedConditions = (item) => unique(item.blocks.filter((b) => b.id in CONDITION_LABELS && b.effect !== "stale").map((b) => b.id));

const unblocksModel = (item) => item.blocks.some((b) => b.id in CONDITION_LABELS && b.effect === "not_calculated");

/** The model inputs worth re-scoring: missing and used by at least one model. Those a model cannot run without first, then most conditions, then name. */
function testableKeys(items) {
  return items
    .filter((item) => item.missing && MEASURABLE_INPUTS[item.key] && affectedConditions(item).length > 0)
    .sort((a, b) => Number(unblocksModel(b)) - Number(unblocksModel(a)) || affectedConditions(b).length - affectedConditions(a).length || a.key.localeCompare(b.key))
    .map((item) => item.key);
}

/** The inputs that get re-scored: the first MAX_TESTED_INPUTS testable ones, so the number of engine calls is bounded. */
const selectForTesting = (items, limit = MAX_TESTED_INPUTS) => testableKeys(items).slice(0, limit);

/** The record with one input set to `value`. */
function scenarioFeatures(features, key, value) {
  return { ...features, [key]: value };
}

/** A low and a high scenario for one input: the ends of its plausible range. */
const scenarioValues = (key) => MEASURABLE_INPUTS[key].range;

/**
 * Compares the shown category before and after setting one input to the ends of its range.
 * `view` objects are { categories: {condition: category}, probabilities: {condition: number|null} }.
 * The category is the one a doctor would see (model, guideline and published score merged), so a guideline that already
 * puts a condition at "high" keeps it there and the test is correctly reported as unable to change it.
 */
function summariseSensitivity({ item, baseline, low, high }) {
  const scores = affectedConditions(item).map((condition) => {
    const known = [baseline.categories[condition], low.categories[condition], high.categories[condition]].filter((c) => c && c !== "unknown");
    return {
      condition,
      label: CONDITION_LABELS[condition],
      baselineProbability: baseline.probabilities[condition] ?? null,
      lowProbability: low.probabilities[condition] ?? null,
      highProbability: high.probabilities[condition] ?? null,
      baselineCategory: baseline.categories[condition] ?? "unknown",
      lowCategory: low.categories[condition] ?? "unknown",
      highCategory: high.categories[condition] ?? "unknown",
      couldChangeCategory: new Set(known).size > 1,
    };
  });
  const [lowValue, highValue] = scenarioValues(item.key);
  return {
    couldChangeCategory: scores.some((s) => s.couldChangeCategory),
    expectedRange: {
      input: { low: lowValue, high: highValue, unit: MEASURABLE_INPUTS[item.key].unit },
      basis: "5th to 95th percentile of US adults (NHANES 2011-2018)",
      scores,
    },
  };
}

const span = (item) => Math.max(0, ...(item.expectedRange?.scores ?? []).map((s) => Math.abs((s.highProbability ?? 0) - (s.lowProbability ?? 0))));

function priorityOf(item) {
  if (item.blocks.some((b) => b.effect === "not_calculated")) return "unblocks";
  if (item.couldChangeCategory === true) return "could_change";
  if (item.blocks.some((b) => b.effect === "overdue")) return "overdue";
  if (item.blocks.some((b) => b.effect === "stale")) return "stale";
  return "minor";
}

const percent = (p) => (p == null ? "unknown" : `${Math.round(p * 100)}%`);

function explain(item) {
  const parts = item.blocks.map((b) => {
    if (b.effect === "not_calculated") return `${b.name} cannot be calculated without it`;
    if (b.effect === "estimated") return `${b.name} estimated it from the other values`;
    if (b.effect === "missing_input") return `${b.name} would use it`;
    if (b.effect === "stale") return `${b.name} is using a result older than a year (last measured ${String(item.lastMeasured).slice(0, 10)})`;
    return item.gapWhy ?? `${b.name} is overdue`;
  });
  const range = item.expectedRange;
  if (range) {
    const moves = range.scores.map(
      (s) => `${s.label} ${percent(s.lowProbability)} to ${percent(s.highProbability)} (${s.couldChangeCategory ? "could change the category" : "same category"})`,
    );
    parts.push(`Re-scored with ${range.input.low} and ${range.input.high} ${range.input.unit}: ${moves.join("; ")}`);
  }
  return `${unique(parts).join(". ")}.`;
}

/** Ranks the items: unblocks a result or could change a category, then overdue care gaps, then stale values, then the rest. */
function rankItems(items) {
  return items
    .map((item) => ({ ...item, priority: priorityOf(item) }))
    .sort(
      (a, b) =>
        PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) ||
        b.blocks.length - a.blocks.length ||
        span(b) - span(a) ||
        a.key.localeCompare(b.key),
    )
    .map(({ missing, mergeInto, gapWhy, ...item }, index) => ({ rank: index + 1, ...item, why: explain({ ...item, gapWhy }) }));
}

module.exports = {
  MAX_ENGINE_CALLS,
  MAX_TESTED_INPUTS,
  STALE_AFTER_DAYS,
  DISCLAIMER,
  modelItems,
  publishedItems,
  careGapItems,
  mergeItems,
  testableKeys,
  selectForTesting,
  scenarioFeatures,
  scenarioValues,
  summariseSensitivity,
  rankItems,
};
