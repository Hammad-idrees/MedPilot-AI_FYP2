// How well a model score matched later outcomes in this clinic, with the refusal rule of the model service:
// AUROC and the calibration line are reported only with at least 50 patients with a later abnormal result and 50 with
// none (the counts keep the field names "confirmed" and "notConfirmed" for API compatibility), and
// below that only counts are given. Smaller, descriptive numbers (observed rate by band, mean predicted against
// observed) need at least 30 patients and carry a Wilson interval, so a small sample does not look precise.

const { DEFAULT_BAND } = require("./riskThresholds");
const m = require("./riskMetrics");
const { OUTCOME_CAVEAT } = require("./riskOutcomes");

const DESCRIPTIVE_MIN_N = 30;
const BAND_MIN_N = 10;
const BINS_MIN_N = 100;
const PATIENTS_PER_BIN = 20;
const MAX_BINS = 10;
const MIN_BINS = 3;
const Z95 = 1.96;

const NOT_ENOUGH = "Not enough data yet";

const CAVEATS = [
  "Verification bias: people are tested when a doctor already suspects the condition, so the patients here are not all patients.",
  "Tests are ordered because of the condition, and the later result often comes from the same test that fed the score, so agreement is likely to look better than it would for screening.",
  "Samples are small. Every figure depends on how long patients were followed up; a patient with no later test is left out, not counted as negative.",
  `${OUTCOME_CAVEAT} The stricter count of patients with a repeat abnormal result is shown beside the main one.`,
  "Outcomes are single measurements in the record, not diagnoses, and none of this has been validated against Pakistani cohorts beyond this clinic's own data.",
];

/** Wilson score interval for a proportion. */
function wilson(events, n) {
  if (n === 0) return null;
  const p = events / n;
  const denominator = 1 + Z95 ** 2 / n;
  const centre = (p + Z95 ** 2 / (2 * n)) / denominator;
  const half = (Z95 * Math.sqrt((p * (1 - p)) / n + Z95 ** 2 / (4 * n ** 2))) / denominator;
  return { low: m.round(Math.max(0, centre - half)), high: m.round(Math.min(1, centre + half)), level: 0.95 };
}

const bandName = (p, band) => (p >= band.highFrom ? "high" : p >= band.mediumFrom ? "medium" : "low");

function describeRows(rows, withRates) {
  return rows.map((row) => ({
    ...row.meta,
    n: row.n,
    confirmed: row.events,
    ...(withRates && row.n >= BAND_MIN_N
      ? { observedRate: m.round(row.events / row.n), observedInterval: wilson(row.events, row.n), meanPredicted: m.round(m.mean(row.p)) }
      : {}),
  }));
}

function byBand(y, p, band, withRates) {
  const rows = ["low", "medium", "high"].map((name) => {
    const idx = y.map((_, i) => i).filter((i) => bandName(p[i], band) === name);
    const range = name === "low" ? `below ${band.mediumFrom}` : name === "medium" ? `${band.mediumFrom} to below ${band.highFrom}` : `${band.highFrom} or more`;
    return { meta: { band: name, range }, n: idx.length, events: idx.reduce((s, i) => s + y[i], 0), p: idx.map((i) => p[i]) };
  });
  return describeRows(rows, withRates);
}

function bins(y, p, n) {
  const count = Math.min(MAX_BINS, Math.floor(n / PATIENTS_PER_BIN));
  if (n < BINS_MIN_N || count < MIN_BINS) return null;
  return m.reliabilityBins(y, p, count).map((row) => ({ ...row, confirmed: row.events }));
}

function inferential(y, p, seed) {
  const interval = (statistic) => m.bootstrapInterval(y, p, statistic, { seed });
  const line = m.calibrationLine(y, p);
  const slopeOf = (ys, ps) => m.calibrationLine(ys, ps)?.slope ?? null;
  const citlOf = (ys, ps) => m.calibrationIntercept(ys, ps);
  const point = (value, ci) => ({ value: m.round(value), interval: ci ? { low: m.round(ci.low), high: m.round(ci.high), level: ci.level } : null });
  return {
    auroc: point(m.auroc(y, p), interval(m.auroc)),
    calibrationSlope: point(line?.slope, interval(slopeOf)),
    calibrationIntercept: point(m.calibrationIntercept(y, p), interval(citlOf)),
    brier: m.round(m.brier(y, p), 4),
  };
}

/** Mean predicted against observed for the probabilities a doctor saw, when any were locally adjusted and there are enough patients. */
function shownBlock(samples, band) {
  if (samples.length < DESCRIPTIVE_MIN_N || !samples.some((s) => s.shown !== s.raw)) return null;
  const y = samples.map((s) => s.y);
  const p = samples.map((s) => s.shown);
  return { meanPredicted: m.round(m.mean(p)), observedRate: m.round(m.mean(y)), byBand: byBand(y, p, band, true) };
}

/**
 * @param {Array<{y: 0|1, raw: number, shown: number}>} samples one per patient
 * @param {{band?: {mediumFrom: number, highFrom: number}, seed?: number}} [options]
 *   Everything is judged on the model's own (raw) probability, so it does not depend on any local adjustment; `shown`
 *   describes what doctors saw when an adjustment was active.
 */
function summarisePerformance(samples, { band = DEFAULT_BAND, seed = 11, inference = true } = {}) {
  const y = samples.map((s) => s.y);
  const p = samples.map((s) => s.raw);
  const n = y.length;
  const confirmed = y.reduce((s, v) => s + v, 0);
  const repeatAbnormal = samples.filter((s) => s.repeat === 1).length;
  const counts = { n, confirmed, notConfirmed: n - confirmed, repeatAbnormal };
  const descriptive = n >= DESCRIPTIVE_MIN_N;
  const reportable = m.reportable(y);

  return {
    ...counts,
    bandsUsed: { mediumFrom: band.mediumFrom, highFrom: band.highFrom },
    byBand: byBand(y, p, band, descriptive),
    descriptive: descriptive
      ? { meanPredicted: m.round(m.mean(p)), observedRate: m.round(confirmed / n), observedInterval: wilson(confirmed, n), difference: m.round(m.mean(p) - confirmed / n), bins: bins(y, p, n) }
      : { message: `${NOT_ENOUGH}: rates need at least ${DESCRIPTIVE_MIN_N} patients with follow-up (${n} so far).` },
    metrics: reportable
      ? { status: "ok", ...(inference ? inferential(y, p, seed) : {}) }
      : { status: "not_enough_data", message: `${NOT_ENOUGH}: AUROC and the calibration line need at least ${m.MIN_EVENTS_FOR_METRICS} patients with a later abnormal result and ${m.MIN_EVENTS_FOR_METRICS} with no later abnormal result (${confirmed} and ${n - confirmed} so far).` },
    shown: shownBlock(samples, band),
  };
}

module.exports = { summarisePerformance, wilson, CAVEATS, NOT_ENOUGH, DESCRIPTIVE_MIN_N };
