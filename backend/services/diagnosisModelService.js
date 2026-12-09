// Calls the local statistical diagnosis model in the ai-engine service (the same service and key as the risk models).
// Its answer is treated as untrusted: every field is checked and copied, nothing else is passed on.
//
// Diagnosis 2.0 (30 diseases, ensemble, answer sets, follow-up questions, evidence review) is used by default;
// DIAGNOSIS_ENGINE_VERSION=v1 returns to the first model. When v2 is not loaded in the engine, v1 answers instead and
// the response says so (engineFallback).
const logger = require("../utils/logger");

// The wait for a diagnosis. 15 s by default; raise it (DIAGNOSIS_TIMEOUT_MS) only for the engine's TabPFN research
// mode, which takes about 40 s per diagnosis.
const TIMEOUT_MS = 15_000;
const PREDICT_TIMEOUT_MS = () => Number(process.env.DIAGNOSIS_TIMEOUT_MS) || TIMEOUT_MS;
// The evidence review waits for MedGemma on Modal: ~30 s warm, several minutes on a cold start of the 27B model.
const REVIEW_TIMEOUT_MS = () => Number(process.env.DIAGNOSIS_REVIEW_TIMEOUT_MS) || 8 * 60 * 1000;
const engineVersion = () => (String(process.env.DIAGNOSIS_ENGINE_VERSION || "v2").trim().toLowerCase() === "v1" ? "v1" : "v2");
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

const url = (v) => (typeof v === "string" && /^https?:\/\/[^\s"<>]{1,500}$/.test(v) ? v : null);
const int = (v, max = 1000) => (Number.isInteger(v) && v >= 0 && v <= max ? v : null);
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
    engine: data.engine === "v2" ? "v2" : "v1",
    diseasesCovered: list(data.diseasesCovered, (d) => (d && id(d.id) ? { id: d.id, label: text(d.label, 80) } : null), 40),
    probabilities: list(data.probabilities, (p) => (p && id(p.disease) && prob(p.probability) != null ? { disease: p.disease, label: text(p.label, 80), probability: prob(p.probability) } : null), 40),
    top: list(
      data.top,
      (t) =>
        t && id(t.disease) && prob(t.probability) != null
          ? {
              disease: t.disease,
              label: text(t.label, 80),
              probability: prob(t.probability),
              symptomProbability: prob(t.symptomProbability),
              ...(prob(t.probabilityWithoutOutbreak) != null ? { probabilityWithoutOutbreak: prob(t.probabilityWithoutOutbreak) } : {}),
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
              ...(URGENCY.includes(t.urgency) ? { urgency: t.urgency } : {}),
            }
          : null,
      3,
    ),
    symptoms: {
      used: list(data.symptoms?.used, symptom),
      negated: list(data.symptoms?.negated, symptom),
      unrecognised: list(data.symptoms?.unrecognised, (s) => text(s, 200)),
      fromVitals: list(data.symptoms?.fromVitals, symptom, 10),
      fromAnswers: list(data.symptoms?.fromAnswers, (s) => (s && id(s.id) ? { id: s.id, label: text(s.label, 80), present: s.present === true } : null), 40),
      fromLanguageModel: list(data.symptoms?.fromLanguageModel, (s) => (s && id(s.id) ? { id: s.id, label: text(s.label, 80), quote: text(s.quote, 200) } : null), 20),
    },
    evidence: {
      used: list(data.evidence?.used, evidenceItem, 300),
      notUsed: list(data.evidence?.notUsed, evidenceItem, 300),
    },
    ...(data.engine === "v2" ? sanitizeV2Fields(data) : {}),
  };
}

const URGENCY = ["routine", "urgent", "emergency"];
const diseaseRef = (d) => (d && id(d.id) ? { id: d.id, label: text(d.label, 80), probability: prob(d.probability) } : null);
const dontMissItem = (d) =>
  d && id(d.id)
    ? {
        id: d.id,
        label: text(d.label, 80),
        urgency: URGENCY.includes(d.urgency) ? d.urgency : null,
        probability: prob(d.probability),
        fits: list(d.fits, (f) => text(f, 80), 10),
        askAbout: d.ask_about && id(d.ask_about.id) ? { id: d.ask_about.id, label: text(d.ask_about.label, 80) } : null,
        reason: text(d.reason, 400),
        citations: list(d.citations, (n) => int(n, 50), 10),
        source: d.source === "llm" ? "llm" : "data",
      }
    : null;

/** The Diagnosis 2.0 additions: answer set, next question, don't-miss list, model agreement, context. */
function sanitizeV2Fields(data) {
  const q = data.nextQuestion;
  return {
    answerSet:
      data.answerSet && Array.isArray(data.answerSet.diseases)
        ? { diseases: list(data.answerSet.diseases, diseaseRef, 30), coverage: prob(data.answerSet.coverage), method: text(data.answerSet.method, 60) }
        : null,
    nextQuestion: q && id(q.symptom) ? { symptom: q.symptom, label: text(q.label, 80), text: text(q.text, 200), expectedGain: num(q.expectedGain) } : null,
    dontMiss: list(data.dontMiss, dontMissItem, 5),
    agreement: prob(data.agreement),
    modelOutputs: list(
      data.modelOutputs,
      (o) => (o && typeof o.model === "string" ? { model: text(o.model, 40), top: list(o.top, (t) => (t && id(t.disease) ? { disease: t.disease, probability: prob(t.probability) } : null), 3) } : null),
      5,
    ),
    // research mode (TabPFN-3 in the ensemble, DIAGNOSIS_TABPFN=1 in the engine); null when it is off
    researchMode:
      data.researchMode && typeof data.researchMode === "object"
        ? { tabpfn: data.researchMode.tabpfn === true, note: text(data.researchMode.note, 300) }
        : null,
    context: {
      used: list(data.context?.used, (u) => (u && typeof u.item === "string" ? { item: text(u.item, 20), value: text(u.value, 20) } : null), 5),
      notUsed: list(data.context?.notUsed, (u) => (u && typeof u.item === "string" ? { item: text(u.item, 20), reason: text(u.reason, 60) } : null), 5),
    },
    // local outbreak factors the engine applied for the patient's city (from the disease radar)
    outbreak: {
      city: text(data.outbreak?.city, 60),
      applied: list(data.outbreak?.applied, (a) => (a && id(a.disease) && num(a.factor) != null ? { disease: a.disease, label: text(a.label, 80), factor: Math.min(2.5, Math.max(1, num(a.factor))) } : null), 15),
      // each raised disease (and the top one) with and without the outbreak, to show what it changed
      impact: list(data.outbreak?.impact, (r) => (r && id(r.disease) && prob(r.probability) != null && prob(r.probabilityWithoutOutbreak) != null
        ? { disease: r.disease, label: text(r.label, 80), factor: Math.min(2.5, Math.max(1, num(r.factor) ?? 1)), probability: prob(r.probability), probabilityWithoutOutbreak: prob(r.probabilityWithoutOutbreak) }
        : null), 16),
    },
  };
}

/** The evidence review (Phase 7): only verified sentences, their StatPearls sources and checked ids come through. */
function sanitizeReview(data) {
  if (!data || typeof data !== "object") return null;
  const diagnosis = sanitizeModelResponse(data.diagnosis);
  if (!diagnosis) return null;
  const r = data.review;
  const review =
    data.reviewed === true && r && typeof r === "object"
      ? {
          model: text(r.model, 120),
          mode: r.mode === "full" ? "full" : r.mode === "fast" ? "fast" : null,
          evidence: r.evidence === true,
          verified: r.verified === true,
          text: text(r.text, 6000),
          claims: list(
            r.claims,
            (c) =>
              c && typeof c.text === "string"
                ? {
                    text: text(c.text, 400),
                    citations: list(c.citations, (n) => int(n, 50), 10),
                    part: ["disease", "objection", "dont_miss", "test"].includes(c.part) ? c.part : null,
                    disease: id(c.disease),
                    test: text(c.test, 120),
                    // for a sceptic objection: what it means for this patient (ask, examine, test, against, fits)
                    ...(c.part === "objection" && c.guide && ["examine", "ask", "against", "test", "fits", "note"].includes(c.guide.kind)
                      ? {
                          guide: {
                            kind: c.guide.kind,
                            disease: id(c.guide.disease),
                            diseaseLabel: text(c.guide.diseaseLabel, 80),
                            items: list(c.guide.items, (x) => text(x, 60), 6),
                            action: text(c.guide.action, 200),
                          },
                        }
                      : {}),
                  }
                : null,
            40,
          ),
          fit: list(r.fit, (f) => (f && id(f.id) ? { id: f.id, supports: list(f.supports, id, 20), against: list(f.against, id, 20) } : null), 5),
          citations: list(r.citations, (c) => (c && int(c.n, 50) != null ? { n: c.n, title: text(c.title, 200), url: url(c.url), disease: id(c.disease) } : null), 10),
          dontMiss: list(r.dontMiss, dontMissItem, 6),
          tests: list(r.tests, (t) => text(t, 120), 8),
          counts: r.counts && typeof r.counts === "object" ? Object.fromEntries(["supported", "unsupported", "contradicted", "uncited"].map((k) => [k, int(r.counts[k]) ?? 0])) : null,
          chapters: list(r.chapters, (c) => text(c, 200), 6),
          fallbackReason: text(r.fallbackReason, 300),
          error: text(r.error, 300),
        }
      : null;
  return { reviewed: Boolean(review), reason: text(data.reason, 300), seconds: num(data.seconds), diagnosis, review };
}

async function callEngine(path, { method = "GET", body, timeoutMs = TIMEOUT_MS } = {}) {
  const base = engineUrl();
  if (!base) return { available: false, reason: "The diagnosis model service is not configured (RISK_ENGINE_URL)." };
  try {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: engineHeaders(),
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.status === 503) return { available: false, reason: "The diagnosis model is not loaded in the model service. Train it with training/train_diagnosis.py." };
    if (!response.ok) return { available: false, reason: `The diagnosis model service responded with status ${response.status}.` };
    return { available: true, data: await response.json() };
  } catch (error) {
    logger.warn("Diagnosis model call failed", { path, message: error.message });
    return { available: false, reason: error.name === "TimeoutError" ? "The diagnosis model service timed out." : "The diagnosis model service is unreachable." };
  }
}

const V1_FIELDS = ["symptoms", "vitals", "labs"];
const pick = (input, keys) => Object.fromEntries(keys.filter((k) => input[k] !== undefined).map((k) => [k, input[k]]));

/**
 * @param {{symptoms: string[], vitals?: object|null, labs?: object[], age?: number, sex?: string, month?: number, answers?: object}} input
 *   de-identified: symptom text, vital signs, lab values, age, sex, the month of the visit and follow-up answers only
 */
async function predictDiagnosis(input) {
  let result;
  let engineFallback = null;
  if (engineVersion() === "v2") {
    result = await callEngine("/v2/predict/diagnosis", { method: "POST", body: input, timeoutMs: PREDICT_TIMEOUT_MS() });
    if (!result.available) {
      engineFallback = result.reason;
      result = await callEngine("/predict/diagnosis", { method: "POST", body: pick(input, V1_FIELDS) });
    }
  } else {
    result = await callEngine("/predict/diagnosis", { method: "POST", body: pick(input, V1_FIELDS) });
  }
  if (!result.available) return result;
  const clean = sanitizeModelResponse(result.data);
  if (!clean) return { available: false, reason: "The diagnosis model returned an unexpected response." };
  return { available: true, data: engineFallback ? { ...clean, engineFallback: `Diagnosis 2.0 was not available (${engineFallback}); the first model answered.` } : clean };
}

/** The on-demand evidence review (Diagnosis 2.0 only). Same de-identified input as predictDiagnosis. */
async function reviewDiagnosis(input) {
  if (engineVersion() !== "v2") return { available: false, reason: "The evidence review needs Diagnosis 2.0 (DIAGNOSIS_ENGINE_VERSION=v2)." };
  const result = await callEngine("/v2/diagnosis/review", { method: "POST", body: input, timeoutMs: REVIEW_TIMEOUT_MS() });
  if (!result.available) return result;
  const clean = sanitizeReview(result.data);
  return clean ? { available: true, data: clean } : { available: false, reason: "The evidence review returned an unexpected response." };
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
  const v2 = result.data?.diagnosisV2;
  if (engineVersion() === "v2" && v2?.ready) {
    return { ok: true, status: 200, body: { status: "ok", provider: "statistical-model", engine: "v2", model: text(v2.version, 60) } };
  }
  const diag = result.data?.diagnosisModel;
  return diag?.ready
    ? { ok: true, status: 200, body: { status: "ok", provider: "statistical-model", model: text(diag.version, 60) } }
    : { ok: false, status: 503, body: { status: "degraded", provider: "statistical-model", detail: "The diagnosis model is not loaded." } };
}

module.exports = { predictDiagnosis, reviewDiagnosis, modelCard, modelHealth, sanitizeModelResponse, sanitizeReview, engineVersion, _resetCardCache: () => { cardCache = null; } };
