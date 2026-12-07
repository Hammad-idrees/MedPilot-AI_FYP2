// Bridge to the two research models in the ai-engine: the neural partial-answer diagnosis ensemble and the monotone
// neural risk model. The backend is the only caller; identifiers never leave it (only age, sex, evidence codes and
// measurements are sent). The engine's answer is untrusted: known fields are checked and copied, nothing else passes.
const logger = require("../utils/logger");

const TIMEOUT_MS = 20_000;
const engineUrl = () => (process.env.RISK_ENGINE_URL || "").replace(/\/$/, "");
const engineHeaders = () => ({
  "Content-Type": "application/json",
  ...(process.env.RISK_ENGINE_API_KEY ? { "X-Engine-Key": process.env.RISK_ENGINE_API_KEY } : {}),
});

const text = (v, max = 300) => (typeof v === "string" ? v.slice(0, max) : null);
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const prob = (v) => (num(v) == null ? null : Math.min(1, Math.max(0, v)));
const int = (v, max = 1000) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
const list = (v, map, max) => (Array.isArray(v) ? v.slice(0, max).map(map).filter(Boolean) : []);
const EVIDENCE_CODE = /^E_\d{1,4}(_@_V_\d{1,4})?$/;
const HEADS = ["diabetes", "heart", "kidney"];
const FEATURES = [
  "age", "male", "bmi", "systolicBp", "diastolicBp", "totalCholesterol", "hdl", "hba1c", "fastingGlucose", "serumGlucose",
  "creatinine", "urea", "sodium", "potassium", "hemoglobin", "acr",
];

const disease = (d) =>
  d && typeof d.disease === "string" && prob(d.probability) != null
    ? { disease: text(d.disease, 80), probability: prob(d.probability), severity: int(d.severity, 5) }
    : null;

function sanitizeNeuralDiagnosis(data) {
  if (!data || typeof data !== "object" || !data.probabilities || !Array.isArray(data.probabilities.top) || !data.differential) return null;
  const stop = ["confident", "question_limit", "continue"].includes(data.stopReason) ? data.stopReason : null;
  if (!stop) return null;
  const q = data.nextQuestion;
  const all = data.probabilities.all && typeof data.probabilities.all === "object" ? data.probabilities.all : {};
  return {
    probabilities: {
      top: list(data.probabilities.top, disease, 5),
      all: Object.fromEntries(Object.entries(all).slice(0, 60).filter(([, p]) => prob(p) != null).map(([k, p]) => [text(k, 80), prob(p)])),
    },
    differential: {
      alpha: prob(data.differential.alpha),
      method: text(data.differential.method, 80),
      list: list(data.differential.list, disease, 49),
      topDiseaseAddedBecauseListWasEmpty: data.differential.topDiseaseAddedBecauseListWasEmpty === true,
      alwaysListed: list(data.differential.alwaysListed, (n) => text(n, 80), 49),
    },
    ensembleDisagreement: num(data.ensembleDisagreement),
    nextQuestion:
      q && typeof q.code === "string" && EVIDENCE_CODE.test(q.code)
        ? { code: q.code, question: text(q.question, 300), value: text(q.value, 120), method: text(q.method, 60) }
        : null,
    stopReason: stop,
    questionsAnswered: int(data.questionsAnswered, 100),
    model: { networks: int(data.model?.networks, 20), tau: prob(data.model?.tau), qMax: int(data.model?.qMax, 100) },
  };
}

function sanitizeNeuralRisk(data) {
  if (!data || typeof data !== "object" || !data.heads || typeof data.heads !== "object") return null;
  const heads = {};
  for (const name of HEADS) {
    const h = data.heads[name];
    if (!h || prob(h.probability) == null) return null;
    heads[name] = {
      probability: prob(h.probability),
      conformalSet: list(h.conformalSet, (s) => (s === "present" || s === "absent" ? s : null), 2),
      conformalAlpha: prob(h.conformalAlpha),
      inputsUsed: list(h.inputsUsed, (f) => (FEATURES.includes(f) ? f : null), 16),
      inputsImputed: list(h.inputsImputed, (f) => (FEATURES.includes(f) ? f : null), 16),
    };
  }
  return {
    heads,
    statement: text(data.statement, 600),
    model: { type: text(data.model?.type, 100), trainedOn: text(data.model?.trainedOn, 100), imputation: text(data.model?.imputation, 200) },
  };
}

async function callEngine(path, body, label) {
  const base = engineUrl();
  if (!base) return { available: false, reason: `The ${label} model service is not configured (RISK_ENGINE_URL).` };
  try {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: engineHeaders(),
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 503) return { available: false, reason: `The ${label} model is not loaded in the model service (its saved files are missing).` };
    if (!response.ok) return { available: false, reason: `The ${label} model service responded with status ${response.status}.` };
    return { available: true, data: await response.json() };
  } catch (error) {
    logger.warn("Neural model call failed", { path, message: error.message });
    return { available: false, reason: error.name === "TimeoutError" ? `The ${label} model service timed out.` : `The ${label} model service is unreachable.` };
  }
}

const finish = (result, sanitize, label) => {
  if (!result.available) return result;
  const clean = sanitize(result.data);
  return clean ? { available: true, data: clean } : { available: false, reason: `The ${label} model returned an unexpected response.` };
};

/** @param {{age:number, sex:string, initialComplaint:string, answers?:Record<string, boolean>}} input de-identified */
async function predictNeuralDiagnosis(input) {
  const body = { age: input.age, sex: input.sex, initialComplaint: input.initialComplaint, answers: input.answers || {} };
  return finish(await callEngine("/predict/neural-diagnosis", body, "neural diagnosis"), sanitizeNeuralDiagnosis, "neural diagnosis");
}

/** @param {Record<string, number|string>} measurements any subset of the NHANES-style inputs; all optional */
async function predictNeuralRisk(measurements) {
  return finish(await callEngine("/predict/neural-risk", measurements, "neural risk"), sanitizeNeuralRisk, "neural risk");
}

module.exports = { predictNeuralDiagnosis, predictNeuralRisk, sanitizeNeuralDiagnosis, sanitizeNeuralRisk };
