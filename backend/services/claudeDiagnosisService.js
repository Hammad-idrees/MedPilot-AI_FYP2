// Differential diagnosis from Claude (Anthropic API). The case text is built from de-identified data only:
// the caller passes no name, CNIC, phone, date of birth, blood group or record id, and nothing here adds them.
const { AppError } = require("../utils/errors");
const { Anthropic, apiKey, getClient, requestStructured, claudeModel } = require("./claudeClient");

const URGENCY = ["routine", "urgent_review", "emergency"];
// Likelihood bands, most likely first. A band has a written definition (see SYSTEM_PROMPT), unlike a bare
// percentage, which a language model cannot calibrate.
const LIKELIHOOD = ["high", "moderate", "low"];

const TEXT_LIMIT = 1500;
const LIST_LIMIT = 12;

const diagnosisModel = claudeModel;

const stringList = { type: "array", items: { type: "string" } };

// Structured outputs constrain the reply to this schema, so the answer is always parseable JSON of this shape.
const DIAGNOSIS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["differentials", "investigations", "urgentFlags", "treatmentGuidance", "followUp", "explanation"],
  properties: {
    differentials: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["diagnosis", "likelihood", "likelihoodBasis", "reasoning", "evidenceFor", "evidenceAgainst", "recommendedNextTests", "urgency"],
        properties: {
          diagnosis: { type: "string" },
          likelihood: { type: "string", enum: LIKELIHOOD },
          likelihoodBasis: { type: "string" },
          reasoning: { type: "string" },
          evidenceFor: stringList,
          evidenceAgainst: stringList,
          recommendedNextTests: stringList,
          urgency: { type: "string", enum: URGENCY },
        },
      },
    },
    investigations: stringList,
    urgentFlags: stringList,
    treatmentGuidance: {
      type: "object",
      additionalProperties: false,
      required: ["firstLine", "notes"],
      properties: { firstLine: { type: "string" }, notes: { type: "string" } },
    },
    followUp: { type: "string" },
    explanation: { type: "string" },
  },
};

const SYSTEM_PROMPT = `You are the differential-diagnosis assistant inside MedPilot AI, a clinical decision support system used by doctors in Pakistan. A physician reads your answer next to the patient and makes every decision; your job is to help them think, not to decide.

You receive one de-identified case: age, sex, body measurements, chronic conditions, allergies, current medicines, the doctor's presenting complaint, symptoms, vitals and notes, the patient's latest recorded vitals, and the results of the lab reports the doctor chose to attach. Lab results carry the laboratory's flag (LOW, HIGH, CRITICAL_LOW, CRITICAL_HIGH) and how many days ago they were taken. When no lab report is attached, do not assume no tests were done: reason from the clinical picture and recommend the tests that matter.

Give the three most likely diagnoses, most likely first:
- Reason from this patient's findings, including abnormal labs. Weigh local epidemiology (tuberculosis, dengue, malaria, enteric fever including XDR typhoid, viral hepatitis, diabetes and its complications, hypertension) as a prior, without letting it override the findings.
- If a dangerous diagnosis is plausible, include it even when it is not the most likely, and mark its urgency.
- likelihood is one band, chosen strictly by these definitions:
  "high": the presentation is typical AND the case contains a confirming or strongly characteristic result (for example a positive specific test, or a diagnostic lab or vital-sign pattern), with nothing important against it.
  "moderate": the presentation fits well, but nothing in the case confirms it yet (the confirming test is not done or not attached), or there are real findings against it.
  "low": possible and worth excluding (for example dangerous to miss), but only weakly supported by the findings.
  A clinical picture alone, however classic, is at most "moderate". A lower-ranked diagnosis is never in a higher band than one ranked above it.
- likelihoodBasis is one short sentence naming the finding, or the missing test, that sets the band.
- evidenceFor and evidenceAgainst contain only findings that appear in the case, written briefly as they appear. evidenceAgainst may also name an expected finding the case reports as absent or normal. Never add findings the case does not contain.
- reasoning is two or three sentences of clinical rationale for that diagnosis.
- recommendedNextTests are the tests that would confirm or exclude that diagnosis, available in Pakistani hospitals.
- urgency: "emergency" for immediate action, "urgent_review" for same-day senior review or treatment, otherwise "routine".

Then:
- investigations: the overall test plan, highest yield first.
- urgentFlags: red flags present in this case that need action now, and notifiable-disease duties. An empty list when there are none.
- treatmentGuidance.firstLine: initial management while the diagnosis is confirmed. Respect the listed allergies, current medicines and any kidney or liver abnormality in the labs. treatmentGuidance.notes: cautions and what would change the plan. Any prescription is still checked by MedPilot's medication safety module.
- followUp: when and what to review.
- explanation: three or four sentences summarising your overall reasoning, and naming the missing information that would most change the differential.

If the case ends with results from MedPilot's statistical model, that is a separate, locally trained and calibrated classifier limited to a fixed set of common diseases. Reason independently from the findings; in the explanation, say in one sentence whether your leading diagnosis agrees with the model's leading one and why or why not. Never restate, recalculate or adjust its percentages: they are shown to the doctor as the model gave them.

If the case is too thin for a confident differential, still give your best three, keep the likelihood bands low and say what is missing in the explanation. Write concise clinical English: keep each text field under 1,000 characters and each list item under 200. The case is de-identified by design; never ask for names or identity numbers.`;

const fmt = (v) => (v === undefined || v === null || String(v).trim() === "" ? null : String(v).trim());

function describeLab(lab) {
  const range =
    lab.refLow != null && lab.refHigh != null
      ? ` (reference ${lab.refLow}-${lab.refHigh})`
      : lab.refHigh != null
        ? ` (reference below ${lab.refHigh})`
        : lab.refLow != null
          ? ` (reference above ${lab.refLow})`
          : "";
  const flag = lab.flag && lab.flag !== "NORMAL" && lab.flag !== "NO_REFERENCE" ? ` ${lab.flag}` : "";
  return `${lab.testName}: ${lab.value} ${lab.unit || ""}`.trim() + `${range}${flag}, ${daysAgoText(lab.daysAgo)}`;
}

function daysAgoText(days) {
  if (days == null) return "date unknown";
  if (days <= 0) return "today";
  return days === 1 ? "1 day ago" : `${days} days ago`;
}

function describeVitals(v) {
  if (!v) return null;
  const parts = [];
  if (v.systolicBp != null && v.diastolicBp != null) parts.push(`BP ${v.systolicBp}/${v.diastolicBp} mmHg`);
  if (v.heartRate != null) parts.push(`HR ${v.heartRate}/min`);
  if (v.respiratoryRate != null) parts.push(`RR ${v.respiratoryRate}/min`);
  if (v.temperatureC != null) parts.push(`Temp ${v.temperatureC} C`);
  if (v.spo2 != null) parts.push(`SpO2 ${v.spo2}%`);
  if (v.glucoseMgDl != null) parts.push(`glucose ${v.glucoseMgDl} mg/dL`);
  if (v.weightKg != null) parts.push(`weight ${v.weightKg} kg`);
  return parts.length ? `${parts.join(", ")} (${daysAgoText(v.daysAgo)})` : null;
}

/**
 * The exact text Claude receives. Every field is de-identified data; see the module comment.
 * @param {object} c
 */
function buildCaseText(c) {
  const lines = [];
  const body = [c.age != null ? `${c.age}-year-old` : "Age unknown", (c.gender || "sex not recorded").toLowerCase()];
  const measures = [];
  if (c.weightKg != null) measures.push(`weight ${c.weightKg} kg`);
  if (c.heightCm != null) measures.push(`height ${c.heightCm} cm`);
  if (c.weightKg != null && c.heightCm) measures.push(`BMI ${(c.weightKg / (c.heightCm / 100) ** 2).toFixed(1)}`);
  lines.push(`Patient: ${body.join(" ")}${measures.length ? `, ${measures.join(", ")}` : ""}`);
  lines.push(`Chronic conditions: ${fmt(c.chronicDiseases) || "none recorded"}`);
  lines.push(`Allergies: ${fmt(c.allergies) || "none recorded"}`);
  lines.push(`Current medicines: ${fmt(c.currentMedications) || "none recorded"}`);
  lines.push("");
  lines.push(`Presenting complaint: ${c.chiefComplaint}`);
  lines.push(`Symptoms: ${c.symptoms.join("; ")}`);
  lines.push(`Vitals noted by the doctor today: ${fmt(c.vitals) || "not given"}`);
  lines.push(`Doctor's additional notes: ${fmt(c.additionalNotes) || "none"}`);
  lines.push("");
  lines.push(`Most recent recorded vitals: ${describeVitals(c.recordedVitals) || "none in the last 30 days"}`);
  const reports = c.labReportsAttached || 0;
  if (c.recordedLabs?.length) {
    lines.push(`Lab results from ${reports === 1 ? "1 lab report" : `${reports} lab reports`} the doctor attached (latest value of each test):`);
    for (const lab of c.recordedLabs) lines.push(`- ${describeLab(lab)}`);
  } else if (reports) {
    lines.push(`Lab results: the attached lab ${reports === 1 ? "report contains" : "reports contain"} no results`);
  } else {
    lines.push("Lab results: the doctor attached no lab report");
  }
  const sm = c.statisticalModel;
  if (sm?.probabilities?.length) {
    lines.push("");
    lines.push(
      `MedPilot's statistical model (covers only: ${sm.covered.join(", ")}) gave: ` +
        sm.probabilities.map((p) => `${p.label} ${Math.round(p.probability * 1000) / 10}%`).join(", ") +
        (sm.abstained ? ". It marked the case as uncertain (no disease reached its threshold)." : "."),
    );
  }
  return lines.join("\n");
}

// Over-long text is cut at the last full sentence (or word) and marked with an ellipsis, never mid-word.
function cleanText(v, max = TEXT_LIMIT) {
  const s = String(v ?? "").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const sentence = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  if (sentence >= max / 2) return `${cut.slice(0, sentence + 1)} …`;
  const word = cut.lastIndexOf(" ");
  return `${(word >= max / 2 ? cut.slice(0, word) : cut).replace(/[\s,;:.]+$/, "")}…`;
}
const cleanList = (v) =>
  (Array.isArray(v) ? v : [])
    .filter((s) => typeof s === "string" && s.trim())
    .map((s) => cleanText(s, 300))
    .slice(0, LIST_LIMIT);

// The model's output is still untrusted input: bound every field before it is shown or saved.
function normaliseAnswer(answer) {
  // An unknown band counts as "low"; a diagnosis is never put in a higher band than the one ranked above it.
  let band = 0;
  const nextBand = (value) => {
    band = Math.max(band, LIKELIHOOD.includes(value) ? LIKELIHOOD.indexOf(value) : LIKELIHOOD.length - 1);
    return LIKELIHOOD[band];
  };
  const differentials = (Array.isArray(answer?.differentials) ? answer.differentials : [])
    .filter((d) => d && typeof d.diagnosis === "string" && d.diagnosis.trim())
    .slice(0, 3)
    .map((d, i) => ({
      rank: i + 1,
      diagnosis: cleanText(d.diagnosis, 200),
      likelihood: nextBand(d.likelihood),
      likelihoodBasis: cleanText(d.likelihoodBasis, 300) || null,
      // no number: the band replaces the model's uncalibrated percentage
      confidence: null,
      reasoning: cleanText(d.reasoning) || null,
      evidenceFor: cleanList(d.evidenceFor),
      evidenceAgainst: cleanList(d.evidenceAgainst),
      recommendedNextTests: cleanList(d.recommendedNextTests),
      urgency: URGENCY.includes(d.urgency) ? d.urgency : "routine",
    }));
  if (!differentials.length) {
    throw new AppError("The AI returned no differential diagnoses. Please try again.", 502);
  }
  const tg = answer.treatmentGuidance || {};
  return {
    differentials,
    investigations: cleanList(answer.investigations),
    urgentFlags: cleanList(answer.urgentFlags),
    treatmentGuidance: cleanText(tg.firstLine) || cleanText(tg.notes) ? { firstLine: cleanText(tg.firstLine) || null, notes: cleanText(tg.notes) || null } : null,
    followUp: cleanText(answer.followUp) || null,
    explanation: cleanText(answer.explanation) || null,
  };
}

/**
 * @param {object} caseData de-identified case (see buildCaseText)
 * @param {{client?: object}} [deps] injectable client for tests
 */
async function requestClaudeDiagnosis(caseData, { client } = {}) {
  const { parsed, model } = await requestStructured({
    system: SYSTEM_PROMPT,
    user: buildCaseText(caseData),
    schema: DIAGNOSIS_SCHEMA,
    label: "diagnosis",
    refusalMessage: "The AI declined to assess this case. Please rely on clinical judgement or rephrase the presentation.",
    client,
  });
  return { ...normaliseAnswer(parsed), model };
}

// Health without spending tokens: retrieving the model's metadata checks the key and that the model exists.
const HEALTH_CACHE_MS = 5 * 60 * 1000;
let healthCache = null;

async function claudeHealth({ client } = {}) {
  const model = diagnosisModel();
  if (!apiKey() && !client) {
    return { ok: false, status: 503, body: { status: "offline", provider: "anthropic", detail: "ANTHROPIC_API_KEY is not set" } };
  }
  if (healthCache && healthCache.expires > Date.now() && !client) return healthCache.result;
  let result;
  try {
    await (client || getClient()).models.retrieve(model, {}, { timeout: 5000, maxRetries: 0 });
    result = { ok: true, status: 200, body: { status: "ok", provider: "anthropic", model } };
  } catch (error) {
    const keyProblem = error instanceof Anthropic.AuthenticationError || error instanceof Anthropic.PermissionDeniedError;
    const missingModel = error instanceof Anthropic.NotFoundError;
    result = {
      ok: false,
      status: 503,
      body: {
        status: keyProblem || missingModel ? "degraded" : "offline",
        provider: "anthropic",
        model,
        detail: keyProblem ? "API key rejected" : missingModel ? `Model ${model} not available` : "Unreachable",
      },
    };
  }
  if (!client) healthCache = { result, expires: Date.now() + (result.ok ? HEALTH_CACHE_MS : 30_000) };
  return result;
}

module.exports = {
  DIAGNOSIS_SCHEMA,
  SYSTEM_PROMPT,
  buildCaseText,
  normaliseAnswer,
  requestClaudeDiagnosis,
  claudeHealth,
  diagnosisModel,
};
