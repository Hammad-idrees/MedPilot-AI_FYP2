// Calls the local statistical diagnosis model in the ai-engine service (the same service and key as the risk models).
// Its answer is treated as untrusted: every field is checked and copied, nothing else is passed on.
const logger = require("../utils/logger");

const TIMEOUT_MS = 15_000;
const MAX_TEXT = 300;
const MAX_LIST = 60;

const engineUrl = () => (process.env.RISK_ENGINE_URL || "").replace(/\/$/, "");
const engineHeaders = () => ({
  "Content-Type": "application/json",
  ...(process.env.RISK_ENGINE_API_KEY ? { "X-Engine-Key": process.env.RISK_ENGINE_API_KEY } : {}),
});

const text = (v, max = MAX_TEXT) => (typeof v === "string" ? v.slice(0, max) : v == null ? null : String(v).slice(0, max));
const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const prob = (v) => {
  const n = num(v);
  return n == null ? null : Math.min(1, Math.max(0, n));
};
const list = (v, map, max = MAX_LIST) => (Array.isArray(v) ? v.slice(0, max).map(map).filter(Boolean) : []);
const ID = /^[a-z_]{2,40}$/;
const id = (v) => (typeof v === "string" && ID.test(v) ? v : null);

const symptom = (s) => (s && id(s.id) ? { id: s.id, label: text(s.label, 80), ...(s.from ? { from: text(s.from, 80) } : {}) } : null);
const effect = (e) => (e && id(e.disease) && num(e.factor) != null ? { disease: e.disease, label: text(e.label, 80), factor: num(e.factor) } : null);
const evidenceItem = (u) =>
  u
    ? {
        code: text(u.code, 40),
        name: text(u.name, 120),
        value: typeof u.value === "number" || typeof u.value === "string" ? (typeof u.value === "string" ? text(u.value, 60) : u.value) : null,
        unit: text(u.unit, 40),
        daysAgo: num(u.daysAgo),
        ...(u.kind ? { kind: u.kind === "vital" ? "vital" : "lab" } : {}),
        ...(u.finding ? { finding: text(u.finding) } : {}),
        ...(u.basis ? { basis: text(u.basis, 500) } : {}),
        ...(Array.isArray(u.effects) ? { effects: list(u.effects, effect, 9) } : {}),
        ...(u.reason ? { reason: text(u.reason) } : {}),
      }
    : null;

/** Copies the fields the backend uses from the model's answer, or returns null when the shape is wrong. */
function sanitizeModelResponse(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.probabilities) || !Array.isArray(data.top)) return null;
  const status = ["ok", "uncertain", "insufficient_symptoms"].includes(data.status) ? data.status : null;
  if (!status) return null;
  return {
    status,
    inScope: data.inScope === true,
    abstained: data.abstained === true,
    abstentionThreshold: prob(data.abstentionThreshold),
    message: text(data.message, 500),
    modelVersion: text(data.modelVersion, 60),
    modelType: text(data.modelType, 300),
    diseasesCovered: list(data.diseasesCovered, (d) => (d && id(d.id) ? { id: d.id, label: text(d.label, 80) } : null), 20),
    probabilities: list(data.probabilities, (p) => (p && id(p.disease) && prob(p.probability) != null ? { disease: p.disease, label: text(p.label, 80), probability: prob(p.probability) } : null), 20),
    top: list(
      data.top,
      (t) =>
        t && id(t.disease) && prob(t.probability) != null
          ? {
              disease: t.disease,
              label: text(t.label, 80),
              probability: prob(t.probability),
              symptomProbability: prob(t.symptomProbability),
              combinedEvidenceFactor: num(t.combinedEvidenceFactor),
              symptomFactors: list(
                t.symptomFactors,
                (f) =>
                  f && id(f.symptom) && num(f.effect) != null
                    ? { symptom: f.symptom, label: text(f.label, 80), effect: num(f.effect), oddsRatio: num(f.oddsRatio) > 0 ? num(f.oddsRatio) : null }
                    : null,
                10,
              ),
              evidenceFactors: list(t.evidenceFactors, (f) => (f && num(f.factor) != null ? { name: text(f.name, 120), finding: text(f.finding), factor: num(f.factor) } : null), 20),
            }
          : null,
      3,
    ),
    symptoms: {
      used: list(data.symptoms?.used, symptom),
      negated: list(data.symptoms?.negated, symptom),
      unrecognised: list(data.symptoms?.unrecognised, (s) => text(s, 200)),
      fromVitals: list(data.symptoms?.fromVitals, symptom, 10),
    },
    evidence: {
      used: list(data.evidence?.used, evidenceItem, 300),
      notUsed: list(data.evidence?.notUsed, evidenceItem, 300),
    },
  };
}

async function callEngine(path, { method = "GET", body } = {}) {
  const base = engineUrl();
  if (!base) return { available: false, reason: "The diagnosis model service is not configured (RISK_ENGINE_URL)." };
  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: engineHeaders(),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 503) return { available: false, reason: "The diagnosis model is not loaded in the model service. Train it with training/train_diagnosis.py." };
    if (!response.ok) return { available: false, reason: `The diagnosis model service responded with status ${response.status}.` };
    return { available: true, data: await response.json() };
  } catch (error) {
    logger.warn("Diagnosis model call failed", { path, message: error.message });
    return { available: false, reason: error.name === "TimeoutError" ? "The diagnosis model service timed out." : "The diagnosis model service is unreachable." };
  }
}

/**
 * @param {{symptoms: string[], vitals?: object|null, labs?: object[]}} input de-identified: symptom text, vital signs and lab values only
 */
async function predictDiagnosis(input) {
  const result = await callEngine("/predict/diagnosis", { method: "POST", body: input });
  if (!result.available) return result;
  const clean = sanitizeModelResponse(result.data);
  return clean ? { available: true, data: clean } : { available: false, reason: "The diagnosis model returned an unexpected response." };
}

// The model card changes only when the model is retrained, so it is cached briefly.
let cardCache = null;
const CARD_TTL_MS = 10 * 60 * 1000;

async function modelCard() {
  if (cardCache && cardCache.expires > Date.now()) return cardCache.value;
  const result = await callEngine("/diagnosis/card");
  if (result.available && result.data && typeof result.data === "object") {
    cardCache = { value: result, expires: Date.now() + CARD_TTL_MS };
  }
  return result;
}

async function modelHealth() {
  const result = await callEngine("/health");
  if (!result.available) return { ok: false, status: 503, body: { status: "offline", provider: "statistical-model", detail: result.reason } };
  const diag = result.data?.diagnosisModel;
  return diag?.ready
    ? { ok: true, status: 200, body: { status: "ok", provider: "statistical-model", model: text(diag.version, 60) } }
    : { ok: false, status: 503, body: { status: "degraded", provider: "statistical-model", detail: "The diagnosis model is not loaded." } };
}

module.exports = { predictDiagnosis, modelCard, modelHealth, sanitizeModelResponse, _resetCardCache: () => { cardCache = null; } };
