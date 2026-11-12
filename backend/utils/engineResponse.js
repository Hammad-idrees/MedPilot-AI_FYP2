// The model service is a separate process. Its answers are checked field by field before they are stored
// or shown, so a bug there (or something impersonating it) cannot crash assessments or put arbitrary
// content into a patient's record. Only whitelisted fields survive.

const CONDITIONS = new Set(["diabetes", "heart", "kidney"]);
const MAX_RESULTS = 10;
const MAX_DRIVERS = 8;
const MAX_LIST = 12;

const isFinite = (v) => typeof v === "number" && Number.isFinite(v);
const text = (v, max) => (typeof v === "string" ? v.slice(0, max) : null);
const strings = (v, max = 100) => (Array.isArray(v) ? v.filter((s) => typeof s === "string").slice(0, MAX_LIST).map((s) => s.slice(0, max)) : []);
const fraction = (v) => isFinite(v) && v >= 0 && v <= 1;

function cleanDriver(raw) {
  if (!raw || typeof raw !== "object") return null;
  const label = text(raw.label, 100);
  if (!label || !isFinite(raw.contribution) || !["increases", "decreases"].includes(raw.direction)) return null;
  return {
    feature: text(raw.feature, 60) || label,
    label,
    value: isFinite(raw.value) ? raw.value : null,
    contribution: raw.contribution,
    direction: raw.direction,
  };
}

function cleanOutOfRange(raw) {
  const range = raw?.trainingRange;
  if (!raw || !text(raw.feature, 100) || !isFinite(raw.value) || !Array.isArray(range) || !range.every(isFinite) || range.length !== 2) return null;
  return { feature: text(raw.feature, 100), value: raw.value, trainingRange: range };
}

function cleanModel(raw) {
  const model = raw && typeof raw === "object" ? raw : {};
  return {
    type: text(model.type, 40) || "unknown",
    trainedOn: text(model.trainedOn, 200) || "unknown",
    rows: isFinite(model.rows) ? model.rows : null,
    cvAuc: isFinite(model.cvAuc) ? model.cvAuc : null,
    caveat: text(model.caveat, 800) || "",
    driversComparedWith: text(model.driversComparedWith, 200) || "a typical patient without this condition",
  };
}

function cleanResult(raw) {
  if (!raw || typeof raw !== "object" || !CONDITIONS.has(raw.condition)) return null;
  const base = { condition: raw.condition, model: cleanModel(raw.model) };

  if (raw.status === "insufficient_data") {
    return { ...base, status: "insufficient_data", message: text(raw.message, 300) || "Not enough data", missing: strings(raw.missing) };
  }
  if (raw.status !== "ok" || !fraction(raw.probability) || !fraction(raw.prevalence)) return null;

  return {
    ...base,
    status: "ok",
    probability: raw.probability,
    prevalence: raw.prevalence,
    drivers: (Array.isArray(raw.drivers) ? raw.drivers : []).slice(0, MAX_DRIVERS).map(cleanDriver).filter(Boolean),
    imputed: strings(raw.imputed),
    outOfRange: (Array.isArray(raw.outOfRange) ? raw.outOfRange : []).slice(0, MAX_LIST).map(cleanOutOfRange).filter(Boolean),
    applicabilityNotes: strings(raw.applicabilityNotes, 300),
  };
}

// Returns { modelVersion, results } or null when the response cannot be trusted at all.
function sanitizeEngineResponse(data) {
  if (!data || typeof data !== "object" || !Array.isArray(data.results) || data.results.length > MAX_RESULTS) return null;
  const results = data.results.map(cleanResult);
  if (data.results.length > 0 && results.every((r) => r === null)) return null;
  return { modelVersion: text(data.modelVersion, 40) || "unknown", results: results.filter(Boolean) };
}

// Model cards are shown to doctors as they are; keep only the known conditions and plain values.
function sanitizeCards(data) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  return Object.fromEntries(
    [...CONDITIONS].filter((c) => data[c] && typeof data[c] === "object").map((c) => [c, JSON.parse(JSON.stringify(data[c]))]),
  );
}

module.exports = { sanitizeEngineResponse, sanitizeCards };
