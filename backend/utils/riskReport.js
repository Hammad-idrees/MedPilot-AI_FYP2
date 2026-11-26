const { INTERVENTIONS } = require("../data/interventions");
const { CATEGORY_RANK, worst } = require("./guidelines");
const { DEFAULT_BAND, DEFAULT_BANDS, DEFAULT_MEDIUM_FROM, DEFAULT_HIGH_FROM, bandFor } = require("./riskThresholds");

// Score bands. They describe how strongly a patient resembles patients with the condition in the
// training data; they are not calibrated treatment thresholds. These are the shipped defaults; a clinic can set its own
// per condition (utils/riskThresholds.js), and they apply to the model score only.
const MEDIUM_FROM = DEFAULT_MEDIUM_FROM;
const HIGH_FROM = DEFAULT_HIGH_FROM;

const CONDITIONS = [
  { key: "diabetes", label: "Type 2 diabetes", ml: "diabetes", guideline: "glycaemia" },
  { key: "heart", label: "Heart disease", ml: "heart", guideline: null },
  { key: "kidney", label: "Chronic kidney disease", ml: "kidney", guideline: "kidney" },
  { key: "hypertension", label: "Hypertension", ml: null, guideline: "bloodPressure" },
  { key: "dyslipidaemia", label: "Dyslipidaemia", ml: null, guideline: "lipids" },
];

const probabilityCategory = (p, band = DEFAULT_BAND) => (p >= band.highFrom ? "high" : p >= band.mediumFrom ? "medium" : "low");
// Never report 0% or 100%: a model trained on a few hundred patients cannot be that certain.
const percent = (p) => (p >= 0.995 ? ">99%" : p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`);

// Which published score may raise which condition, and to what. Only a raise is ever applied: a low or missing
// score contributes nothing, so it can neither lower a category nor turn an unknown one into "low".
//   IDRS is a screening tool, so even a high score only reaches "medium" for diabetes.
//   KFRE 5-year risk of 5% or more raises kidney to medium and 15% or more to high (referral-oriented cut-offs
//   chosen by MedPilot; the equation itself defines no categories). The score's own `level` already encodes them.
const PUBLISHED_RAISES = {
  diabetes: { scoreId: "idrs", raiseTo: { high: "medium" } },
  kidney: { scoreId: "kfre", raiseTo: { medium: "medium", high: "high" } },
};

function publishedRaise(conditionKey, publishedScores) {
  const rule = PUBLISHED_RAISES[conditionKey];
  const score = rule && publishedScores.find((s) => s.id === rule.scoreId && s.status === "ok");
  const category = score && rule.raiseTo[score.level];
  return category
    ? { id: score.id, name: score.name, value: score.value, unit: score.unit, category, ...(score.stale ? { stale: true, staleNote: score.staleNote } : {}) }
    : null;
}

function describeDrivers(drivers) {
  const top = drivers.filter((d) => Math.abs(d.contribution) >= 0.1).slice(0, 3);
  return top.length ? top.map((d) => `${d.label.toLowerCase()} ${d.direction === "increases" ? "raises" : "lowers"} it`).join(", ") : null;
}

function summarise(ml, guideline, category, published = null) {
  const parts = [];
  if (ml?.status === "ok") {
    const drivers = describeDrivers(ml.drivers);
    const range = ml.probabilityInterval ? ` (plausible range ${percent(ml.probabilityInterval.low)} to ${percent(ml.probabilityInterval.high)}, model uncertainty only)` : "";
    const estimated = ml.imputedInputs?.length ? `; ${ml.imputedInputs.map((i) => i.label.toLowerCase()).join(", ")} not measured, so estimated` : "";
    const adjusted = ml.locallyAdjusted ? ` (locally adjusted from the original ${percent(ml.rawProbability)})` : "";
    parts.push(
      `Model score ${percent(ml.probability)}${adjusted}${range} (${percent(ml.prevalence)} of the training patients had this condition)` +
        (drivers ? `; ${drivers}` : "") +
        estimated,
    );
  }
  if (guideline) parts.push(`${guideline.status}: ${guideline.detail}`);
  if (published) parts.push(`${published.name}: ${published.value} ${published.unit}, which supports at least ${published.category} concern${published.stale ? ` (${published.staleNote})` : ""}`);
  if (parts.length === 0) parts.push(ml?.message || "Not enough data to assess.");
  return `${parts.join(". ")}${category === "unknown" ? "" : "."}`.replace(/\.+$/, ".");
}

// Merges each model's score with the guideline status for the same condition. The shown category is
// the more severe of the two, so a normal-looking score can never hide a guideline-range result.
// `bands` are the clinic's model-score bands by condition key; they move the model's own category only.
function buildConditions({ mlResults = [], mlUnavailableReason = null, guidelines = {}, publishedScores = [], bands = DEFAULT_BANDS }) {
  const byModel = Object.fromEntries(mlResults.map((r) => [r.condition, r]));

  return CONDITIONS.flatMap(({ key, label, ml: mlKey, guideline: guidelineKey }) => {
    let ml = mlKey ? byModel[mlKey] || null : null;
    const guideline = guidelineKey ? guidelines[guidelineKey] || null : null;

    // A condition that only the model can judge is kept as an "unknown" card with the reason,
    // instead of silently disappearing when the model service is down.
    if (!ml && mlKey && mlUnavailableReason) ml = { condition: mlKey, status: "unavailable", message: mlUnavailableReason };
    const published = publishedRaise(key, publishedScores);
    if (!ml && !guideline && !published) return [];

    const band = bandFor(bands, key);
    const categories = [];
    if (ml?.status === "ok") categories.push(probabilityCategory(ml.probability, band));
    if (guideline) categories.push(guideline.category);
    if (published) categories.push(published.category);
    const category = categories.length ? worst(categories) : "unknown";

    return [
      {
        key,
        label,
        category,
        probability: ml?.status === "ok" ? ml.probability : null,
        // The model's own band, kept apart from the merged category so the UI can colour the score bar honestly.
        mlCategory: ml?.status === "ok" ? probabilityCategory(ml.probability, band) : null,
        // The bands the model category was judged against, so a stored result can be read later.
        ...(ml?.status === "ok" ? { thresholds: { mediumFrom: band.mediumFrom, highFrom: band.highFrom } } : {}),
        // Set when a local recalibration changed the score: `probability` is then the adjusted value.
        ...(ml?.locallyAdjusted ? { locallyAdjusted: true, rawProbability: ml.rawProbability, recalibration: ml.recalibration } : {}),
        ml,
        guideline,
        ...(published ? { publishedScore: published } : {}),
        summary: summarise(ml, guideline, category, published),
        interventions: category === "unknown" ? [] : INTERVENTIONS[key][category],
      },
    ];
  });
}

// "unknown" when nothing could be assessed, so an empty record is never reported as low risk.
function topCategory(conditions) {
  const known = conditions.filter((c) => c.category !== "unknown");
  if (known.length === 0) return "unknown";
  return known.reduce((top, c) => (CATEGORY_RANK[c.category] > CATEGORY_RANK[top] ? c.category : top), "low");
}

module.exports = { CONDITIONS, PUBLISHED_RAISES, MEDIUM_FROM, HIGH_FROM, probabilityCategory, buildConditions, topCategory };
