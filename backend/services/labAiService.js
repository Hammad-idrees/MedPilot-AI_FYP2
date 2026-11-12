// An AI explanation of a patient's lab results as a whole (on the doctor's request). It reads every latest
// result in the context of the patient's age, sex, conditions and medicines, together with the trends and
// patterns MedPilot's fixed rules found, and covers results no rule covers. It explains; it does not diagnose,
// and the rule-based interpretation stays on the page as the verified base.
// The model never sees a name, CNIC, phone number, date of birth or record id.
const { ageInYears } = require("../utils/labFlagging");
const medicationSafetyService = require("./medicationSafetyService");
const { requestStructured } = require("./claudeClient");

const MAX_RESULTS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;
const URGENCY = ["urgent", "soon", "routine"];

const str = { type: "string" };
const strList = { type: "array", items: str };

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["overview", "keyFindings", "possibleExplanations", "nextSteps", "reassuring", "caveats"],
  properties: {
    overview: str,
    keyFindings: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["title", "explanation", "tests", "urgency"],
        properties: { title: str, explanation: str, tests: strList, urgency: { type: "string", enum: URGENCY } },
      },
    },
    possibleExplanations: {
      type: "array",
      items: { type: "object", additionalProperties: false, required: ["explanation", "basedOn"], properties: { explanation: str, basedOn: str } },
    },
    nextSteps: strList,
    reassuring: strList,
    caveats: strList,
  },
};

const SYSTEM = `You help a doctor in Pakistan read one patient's laboratory results, inside the MedPilot AI clinical decision support system. The doctor decides; you explain.

You receive the patient's latest value of each test (with the laboratory's normal range, its flag and how many days ago it was taken), the trends MedPilot detected across earlier results, the patterns MedPilot's fixed rules found, and the patient's age, sex, conditions and current medicines.

Rules:
- Explain what the results mean together, for this patient: link them to the patient's conditions and medicines (for example metformin and low B12, diuretics and low potassium, statins and raised CK).
- keyFindings: the abnormal results or combinations that matter most, most important first. Group related results. Mark urgency: "urgent" for same-day action, "soon" for within days, otherwise "routine".
- Cover abnormal results that the rule patterns do not mention.
- possibleExplanations: the likely causes, each with the results it rests on. Do not give a definitive diagnosis.
- nextSteps: the tests or actions that would clarify the picture, available in Pakistan.
- reassuring: normal or improving results worth noting.
- caveats: old results (more than 90 days), single values that need repeating, and anything that limits the reading.
- Use only the results given. Never invent a value, a range or a test. If something important is missing, say so.
- Be concise: each explanation under 400 characters, the overview 2-4 sentences.`;

const daysAgo = (date) => Math.max(0, Math.floor((Date.now() - new Date(date)) / DAY_MS));
const range = (r) => (r.refLow != null && r.refHigh != null ? `${r.refLow}-${r.refHigh}` : r.refHigh != null ? `below ${r.refHigh}` : r.refLow != null ? `above ${r.refLow}` : "no range");

/** The de-identified text the model reads. Exported for tests. */
function buildLabCaseText({ patient, meds, latest, interpretation }) {
  const age = ageInYears(patient.dateOfBirth);
  const abnormalFirst = [...latest].sort((a, b) => (a.flag === "NORMAL") - (b.flag === "NORMAL")).slice(0, MAX_RESULTS);
  return [
    `Patient: ${age}-year-old ${String(patient.gender || "sex not recorded").toLowerCase()}`,
    `Chronic conditions: ${patient.chronicDiseases?.trim() || "none recorded"}`,
    `Current medicines: ${meds.length ? meds.join(", ") : "none recorded"}`,
    "",
    "Latest result of each test:",
    ...abnormalFirst.map(
      (r) => `- ${r.testName}: ${r.value} ${r.unit || ""} (normal ${range(r)}) ${r.flag.replace("_", " ").toLowerCase()}, ${daysAgo(r.reportDate)} days ago`.replace(/\s+/g, " "),
    ),
    "",
    `Trends MedPilot detected: ${interpretation.trends.length ? interpretation.trends.map((t) => `${t.title}: ${t.change.text}`).join("; ") : "none"}`,
    `Patterns MedPilot's rules found: ${interpretation.patterns.length ? interpretation.patterns.map((p) => p.title).join("; ") : "none"}`,
  ].join("\n");
}

async function explainLabs(doctorId, patientId, { latest, interpretation, client } = {}) {
  const patient = await medicationSafetyService.loadPatientForDoctor(doctorId, patientId);
  const meds = medicationSafetyService.parseCurrentMedications(patient.currentMedications).map((m) => m.drugName);
  const { parsed, model } = await requestStructured({
    system: SYSTEM,
    user: buildLabCaseText({ patient, meds, latest, interpretation }),
    schema: SCHEMA,
    label: "lab explanation",
    service: "Claude lab service",
    maxTokens: 8000,
    effort: "medium",
    refusalMessage: "The AI declined to explain these results. Please rely on the rule-based interpretation and clinical judgement.",
    client,
  });

  const clip = (v, max = 600) => String(v ?? "").trim().slice(0, max);
  const list = (v, n = 8) => (Array.isArray(v) ? v.map((s) => clip(s, 400)).filter(Boolean).slice(0, n) : []);
  return {
    model,
    generatedAt: new Date().toISOString(),
    overview: clip(parsed.overview, 1200),
    keyFindings: (Array.isArray(parsed.keyFindings) ? parsed.keyFindings : []).slice(0, 8).map((f) => ({
      title: clip(f.title, 200),
      explanation: clip(f.explanation),
      tests: list(f.tests, 10),
      urgency: URGENCY.includes(f.urgency) ? f.urgency : "routine",
    })),
    possibleExplanations: (Array.isArray(parsed.possibleExplanations) ? parsed.possibleExplanations : [])
      .slice(0, 6)
      .map((e) => ({ explanation: clip(e.explanation), basedOn: clip(e.basedOn, 300) })),
    nextSteps: list(parsed.nextSteps),
    reassuring: list(parsed.reassuring),
    caveats: list(parsed.caveats),
    note: "AI explanation of the recorded results. It is not a diagnosis: check it against the results and the rule-based interpretation above.",
  };
}

module.exports = { explainLabs, buildLabCaseText };
