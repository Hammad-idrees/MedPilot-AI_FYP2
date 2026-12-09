// Builds the diagnosis report from the local statistical model's answer and the disease knowledge file. Everything here
// is fixed rules: no language model is involved. The model's probabilities are shown as they are and never changed.
const { DISEASE_KNOWLEDGE, REVIEW_STATUS, matchModelDisease } = require("../data/diseaseKnowledge");
const { assessSeverity } = require("./severity");

const pct = (p) => Math.round(p * 1000) / 10; // 0.7234 -> 72.3
// No diagnosis is ever certain: the extremes are written as ">99%" and "<1%", never "100%" or "0%".
const pctText = (p) => (p >= 0.995 ? ">99%" : p < 0.005 ? "<1%" : `${pct(p)}%`);
const SYMPTOM_EFFECT_MIN = 0.005; // half a percentage point: smaller effects are noise

function joinList(items) {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

const labValue = (labs, code) => {
  const hit = (labs || []).find((l) => String(l.testCode || l.code || "").toUpperCase() === code);
  return hit && typeof hit.value === "number" ? hit.value : null;
};

/** How urgent each diagnosis is, from the patient's vital signs and labs (fixed rules). */
function urgencyFor(disease, { vitals, labs }) {
  const sbp = vitals?.systolicBp;
  const spo2 = vitals?.spo2;
  const rr = vitals?.respiratoryRate;
  const plt = labValue(labs, "PLT");
  if (typeof sbp === "number" && sbp < 90) return "emergency";
  switch (disease) {
    case "pneumonia":
      return (typeof spo2 === "number" && spo2 < 92) || (typeof rr === "number" && rr >= 30) ? "emergency" : "urgent_review";
    case "dengue":
      if (plt != null && plt < 20) return "emergency";
      return plt != null && plt < 100 ? "urgent_review" : "routine";
    case "malaria":
    case "typhoid":
      return "urgent_review"; // treatment (and a blood culture or film) should start the same day
    // Diagnosis 2.0 diseases
    case "heart_attack":
    case "anaphylaxis":
      return "emergency"; // ECG within 10 minutes / adrenaline now, whatever the vital signs
    case "copd":
    case "asthma":
      return (typeof spo2 === "number" && spo2 < 92) || (typeof rr === "number" && rr >= 30) ? "emergency" : "urgent_review";
    case "stable_angina":
    case "whooping_cough":
      return "urgent_review";
    default:
      return "routine";
  }
}

// A disease the model rates very unlikely gets no disease-specific urgency (a "pneumonia <1%: urgent review" badge
// would mislead); shock found in the vital signs still makes every diagnosis an emergency.
const URGENCY_MIN_PROBABILITY = 0.05;
function urgencyOf(t, context) {
  if (t.probability >= URGENCY_MIN_PROBABILITY) return urgencyFor(t.disease, context);
  const shock = typeof context?.vitals?.systolicBp === "number" && context.vitals.systolicBp < 90;
  return shock ? "emergency" : "routine";
}

/** Red flags in the measured values themselves, whatever the diagnosis. */
function measuredRedFlags({ vitals, labs }) {
  const flags = [];
  if (typeof vitals?.systolicBp === "number" && vitals.systolicBp < 90) flags.push(`Systolic blood pressure ${vitals.systolicBp} mmHg: possible shock, assess as an emergency.`);
  if (typeof vitals?.spo2 === "number" && vitals.spo2 < 92) flags.push(`Oxygen saturation ${vitals.spo2}%: give oxygen and assess for admission.`);
  if (typeof vitals?.respiratoryRate === "number" && vitals.respiratoryRate >= 30) flags.push(`Respiratory rate ${vitals.respiratoryRate}/min: severe respiratory distress.`);
  if (typeof vitals?.temperatureC === "number" && vitals.temperatureC >= 40) flags.push(`Temperature ${vitals.temperatureC} C: very high fever.`);
  for (const lab of labs || []) {
    if (lab.flag === "CRITICAL_LOW" || lab.flag === "CRITICAL_HIGH") {
      flags.push(`${lab.testName} ${lab.value} ${lab.unit || ""} is critically ${lab.flag === "CRITICAL_LOW" ? "low" : "high"}.`.replace(/\s+/g, " ").trim());
    }
  }
  return flags;
}

// A symptom matters when it multiplies the odds by at least this much (or divides them). Older model answers without an
// odds ratio fall back to the change in probability.
const ODDS_MIN = 1.2;
const raises = (f) => (f.oddsRatio != null ? f.oddsRatio >= ODDS_MIN : f.effect >= SYMPTOM_EFFECT_MIN);
const lowers = (f) => (f.oddsRatio != null ? f.oddsRatio <= 1 / ODDS_MIN : f.effect <= -SYMPTOM_EFFECT_MIN);
const oddsText = (r) => (r >= 10 ? Math.round(r) : r < 0.1 ? Math.round(r * 100) / 100 : Math.round(r * 10) / 10);
function factorText(f) {
  if (f.oddsRatio != null) return `${f.label} (odds x${oddsText(f.oddsRatio)})`;
  return `${f.label} (${f.effect >= 0 ? "raises" : "lowers"} it by ${Math.round(Math.abs(f.effect) * 1000) / 10} points)`;
}

// What moved the probability away from the symptoms-only figure, named from the factors the engine applied.
function adjustedBy(t) {
  const names = t.evidenceFactors.filter((f) => f.factor !== 1).map((f) => String(f.name || ""));
  const parts = [];
  if (names.some((n) => n.startsWith("Age, sex and season"))) parts.push("age, sex and season");
  if (names.some((n) => !n.startsWith("Age, sex and season") && !n.startsWith("Local outbreak"))) parts.push("lab and vital-sign results");
  const outbreak = names.find((n) => n.startsWith("Local outbreak"));
  if (outbreak) parts.push(`the ${outbreak.charAt(0).toLowerCase()}${outbreak.slice(1)} signal`);
  return parts.length ? joinList(parts) : "the patient's context";
}

function differentialFrom(t, rank, model, context) {
  const knowledge = DISEASE_KNOWLEDGE[t.disease] || null;
  const up = t.symptomFactors.filter(raises);
  const down = t.symptomFactors.filter(lowers);
  const labUp = t.evidenceFactors.filter((f) => f.factor > 1);
  const labDown = t.evidenceFactors.filter((f) => f.factor < 1);
  const evidenceChanged = t.symptomProbability != null && Math.abs(t.probability - t.symptomProbability) >= 0.005;

  const reasoningParts = [];
  if (up.length) reasoningParts.push(`From the symptoms entered, ${joinList(up.slice(0, 3).map((f) => f.label.toLowerCase()))} raise it most`);
  if (down.length) reasoningParts.push(`${joinList(down.slice(0, 2).map((f) => f.label.toLowerCase()))} lower${down.length === 1 ? "s" : ""} it`);
  let reasoning = reasoningParts.length ? `${reasoningParts.join("; ")}.` : "";
  if (evidenceChanged) {
    reasoning += ` The symptoms alone give ${pctText(t.symptomProbability)}; ${adjustedBy(t)} move it to ${pctText(t.probability)}.`;
  }
  if (t.probabilityWithoutOutbreak != null) {
    reasoning += ` Without the local outbreak signal it would be ${pctText(t.probabilityWithoutOutbreak)}.`;
  }

  const severity = assessSeverity(t.disease, {
    symptoms: (model.symptoms?.used || []).map((s) => s.id),
    dangerSigns: context.dangerSigns,
    vitals: context.vitals,
    labs: context.labs,
    age: context.age,
    gender: context.gender,
    chronic: context.chronic,
    daysOfIllness: context.daysOfIllness,
  });
  let urgency = urgencyOf(t, context);
  // a severe form of a disease the model rates at all likely is an emergency, whatever the per-disease rule says
  if (severity?.tone === "danger" && t.probability >= URGENCY_MIN_PROBABILITY) urgency = "emergency";

  return {
    rank,
    diseaseId: t.disease,
    diagnosis: t.label,
    severity,
    source: "statistical-model",
    modelVersion: model.modelVersion,
    probability: t.probability,
    symptomProbability: t.symptomProbability,
    ...(t.probabilityWithoutOutbreak != null ? { probabilityWithoutOutbreak: t.probabilityWithoutOutbreak } : {}),
    confidence: pct(t.probability),
    likelihood: null,
    likelihoodBasis: evidenceChanged
      ? `${pctText(t.probability)} from the statistical model (${pctText(t.symptomProbability)} from symptoms alone, then adjusted by ${adjustedBy(t)}${
          t.probabilityWithoutOutbreak != null ? `; ${pctText(t.probabilityWithoutOutbreak)} without the outbreak signal` : ""
        }).`
      : `${pctText(t.probability)} from the statistical model, based on the symptoms entered.`,
    reasoning: reasoning.trim() || null,
    evidenceFor: [...up.map(factorText), ...labUp.map((f) => `${f.finding} (odds x${f.factor})`)],
    evidenceAgainst: [...down.map(factorText), ...labDown.map((f) => `${f.finding} (odds x${f.factor})`)],
    recommendedNextTests: knowledge ? knowledge.tests.map((x) => `${x.test}: ${x.why}`) : [],
    urgency,
    guidelineId: knowledge?.guidelineId ?? null,
    guidelineNote: knowledge?.guidelineNote ?? null,
    redFlags: knowledge?.redFlags ?? [],
    followUp: knowledge?.followUp ?? null,
    notifiable: knowledge?.notifiable ?? false,
  };
}

/**
 * @param {object} model sanitised model answer (diagnosisModelService)
 * @param {{vitals: object|null, labs: object[]}} context the vital signs and lab results the model was given
 */
function buildLocalReport(model, context) {
  const differentials = model.status === "insufficient_symptoms" ? [] : model.top.map((t, i) => differentialFrom(t, i + 1, model, context));
  const top = differentials[0];

  const investigations = [];
  for (const d of differentials.slice(0, 2)) {
    for (const t of d.recommendedNextTests) if (!investigations.includes(t)) investigations.push(t);
  }

  const urgentFlags = measuredRedFlags(context);
  // a severe form of a likely diagnosis comes first
  for (const d of differentials) {
    if (d.severity?.tone === "danger" && d.probability >= URGENCY_MIN_PROBABILITY) {
      urgentFlags.unshift(`${d.severity.label}: ${d.severity.criteria.filter((x) => x.met).map((x) => x.text.toLowerCase()).join(", ")}. ${d.severity.note || ""}`.trim());
    }
  }
  if (top && top.urgency !== "routine") urgentFlags.push(...top.redFlags.slice(0, 2));

  let explanation;
  if (model.status === "insufficient_symptoms") {
    explanation = model.message;
  } else {
    const ranking = differentials.map((d) => `${d.diagnosis} ${pctText(d.probability)}`).join(", ");
    const used = model.symptoms.used.length;
    const labsUsed = model.evidence.used.filter((u) => u.kind === "lab").length;
    const vitalsUsed = model.evidence.used.filter((u) => u.kind === "vital").length;
    explanation =
      `MedPilot's statistical model ranks: ${ranking}. It read ${used} symptom${used === 1 ? "" : "s"} from your entry` +
      (labsUsed || vitalsUsed ? ` and adjusted the result with ${labsUsed} lab and ${vitalsUsed} vital-sign finding${labsUsed + vitalsUsed === 1 ? "" : "s"}` : "") +
      ". " +
      (model.abstained ? `${model.message} ` : "") +
      `It covers ${model.diseasesCovered?.length || "a fixed set of"} common diseases only; a diagnosis outside them will not appear here.`;
  }

  return {
    differentials,
    investigations,
    urgentFlags: [...new Set(urgentFlags)],
    treatmentGuidance: null,
    followUp: top ? `${top.followUp}${top.notifiable ? " This disease is notifiable: report it to the district health office." : ""}` : null,
    explanation,
    contentReview: REVIEW_STATUS,
  };
}

/**
 * Lines up the AI's differentials with the statistical model's diseases. The model's probabilities are attached as they
 * are; the AI's answer never changes them.
 * @param {object[]} aiDifferentials normalised Claude differentials
 * @param {object|null} model sanitised model answer, or null when the model was unavailable
 */
function compareWithModel(aiDifferentials, model) {
  const probabilityOf = new Map((model?.probabilities || []).map((p) => [p.disease, p.probability]));
  const differentials = aiDifferentials.map((d) => {
    const modelDisease = matchModelDisease(d.diagnosis);
    return { ...d, modelDisease, modelProbability: modelDisease && probabilityOf.has(modelDisease) ? probabilityOf.get(modelDisease) : null };
  });

  const modelTop = model && model.status !== "insufficient_symptoms" ? model.top[0] : null;
  const aiTop = differentials[0];
  let agreement;
  if (!modelTop) {
    agreement = { status: "no_model", message: "The statistical model gave no result for this case, so there is nothing to compare." };
  } else if (!aiTop?.modelDisease) {
    agreement = {
      status: "outside_model",
      message: `The AI's leading diagnosis (${aiTop?.diagnosis}) is not one of the diseases the statistical model covers. The model's leading diagnosis is ${modelTop.label} (${pctText(modelTop.probability)}).`,
    };
  } else if (aiTop.modelDisease === modelTop.disease) {
    agreement = { status: "agrees", message: `The AI and the statistical model agree on the leading diagnosis: ${modelTop.label} (model ${pctText(modelTop.probability)}).` };
  } else {
    agreement = {
      status: "disagrees",
      message:
        `The AI ranks ${aiTop.diagnosis} first (model ${pctText(aiTop.modelProbability ?? 0)}), while the statistical model ranks ${modelTop.label} first ` +
        `(${pctText(modelTop.probability)}). Review the findings for both before deciding.`,
    };
  }
  return { differentials, agreement };
}

module.exports = { buildLocalReport, compareWithModel, urgencyFor, measuredRedFlags, pctText };
