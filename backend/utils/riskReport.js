const { INTERVENTIONS } = require("../data/interventions");
const { CATEGORY_RANK, worst } = require("./guidelines");

// Score bands. They describe how strongly a patient resembles patients with the condition in the
// training data; they are not calibrated treatment thresholds.
const MEDIUM_FROM = 0.3;
const HIGH_FROM = 0.6;

const CONDITIONS = [
  { key: "diabetes", label: "Type 2 diabetes", ml: "diabetes", guideline: "glycaemia" },
  { key: "heart", label: "Heart disease", ml: "heart", guideline: null },
  { key: "kidney", label: "Chronic kidney disease", ml: "kidney", guideline: "kidney" },
  { key: "hypertension", label: "Hypertension", ml: null, guideline: "bloodPressure" },
  { key: "dyslipidaemia", label: "Dyslipidaemia", ml: null, guideline: "lipids" },
];

const probabilityCategory = (p) => (p >= HIGH_FROM ? "high" : p >= MEDIUM_FROM ? "medium" : "low");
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
  return category ? { id: score.id, name: score.name, value: score.value, unit: score.unit, category } : null;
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
    parts.push(
      `Model score ${percent(ml.probability)}${range} (${percent(ml.prevalence)} of the training patients had this condition)` +
        (drivers ? `; ${drivers}` : "") +
        estimated,
    );
  }
  if (guideline) parts.push(`${guideline.status}: ${guideline.detail}`);
  if (published) parts.push(`${published.name}: ${published.value} ${published.unit}, which supports at least ${published.category} concern`);
  if (parts.length === 0) parts.push(ml?.message || "Not enough data to assess.");
  return `${parts.join(". ")}${category === "unknown" ? "" : "."}`.replace(/\.+$/, ".");
}

// Merges each model's score with the guideline status for the same condition. The shown category is
// the more severe of the two, so a normal-looking score can never hide a guideline-range result.
function buildConditions({ mlResults = [], mlUnavailableReason = null, guidelines = {}, publishedScores = [] }) {
  const byModel = Object.fromEntries(mlResults.map((r) => [r.condition, r]));

  return CONDITIONS.flatMap(({ key, label, ml: mlKey, guideline: guidelineKey }) => {
    let ml = mlKey ? byModel[mlKey] || null : null;
    const guideline = guidelineKey ? guidelines[guidelineKey] || null : null;

    // A condition that only the model can judge is kept as an "unknown" card with the reason,
    // instead of silently disappearing when the model service is down.
    if (!ml && mlKey && mlUnavailableReason) ml = { condition: mlKey, status: "unavailable", message: mlUnavailableReason };
    const published = publishedRaise(key, publishedScores);
    if (!ml && !guideline && !published) return [];

    const categories = [];
    if (ml?.status === "ok") categories.push(probabilityCategory(ml.probability));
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
        mlCategory: ml?.status === "ok" ? probabilityCategory(ml.probability) : null,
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
