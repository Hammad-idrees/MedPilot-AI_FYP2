// Small, dependency-free statistics for checking and recalibrating a risk model on local outcomes.
// Pure functions. Randomness comes from a seeded generator, so a bootstrap or a fold split gives the same answer twice.
//
// Definitions follow ai-engine/risk_engine/metrics.py: the calibration intercept (calibration-in-the-large) is the
// logit shift that makes the mean prediction equal the event rate with the slope fixed at 1; the calibration slope is
// the coefficient of logit(p) in a logistic regression of the outcome. Both are fitted by Newton-Raphson.

const EPS = 1e-6;
const MAX_ITERATIONS = 60;
const TOLERANCE = 1e-9;
const SHIFT_LIMIT = 20;
const MIN_EVENTS_FOR_METRICS = 50; // same refusal rule as ai-engine/risk_engine/metrics.py

const clip = (p) => Math.min(1 - EPS, Math.max(EPS, p));
const logit = (p) => Math.log(clip(p) / (1 - clip(p)));
const sigmoid = (z) => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));
const sum = (values) => values.reduce((total, v) => total + v, 0);
const mean = (values) => (values.length ? sum(values) / values.length : null);
const round = (n, digits = 3) => (Number.isFinite(n) ? Math.round(n * 10 ** digits) / 10 ** digits : null);

/** Seeded generator (mulberry32): returns a function giving numbers in [0, 1). */
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** True when there are enough events and non-events to report calibration and discrimination at all. */
function reportable(y) {
  const events = sum(y);
  return events >= MIN_EVENTS_FOR_METRICS && y.length - events >= MIN_EVENTS_FOR_METRICS;
}

/** Area under the ROC curve (Mann-Whitney, ties counted half). Null when only one class is present. */
function auroc(y, p) {
  const order = y.map((_, i) => i).sort((a, b) => p[a] - p[b]);
  const ranks = new Array(y.length);
  for (let start = 0; start < order.length; ) {
    let end = start;
    while (end + 1 < order.length && p[order[end + 1]] === p[order[start]]) end += 1;
    const averageRank = (start + end) / 2 + 1;
    for (let k = start; k <= end; k += 1) ranks[order[k]] = averageRank;
    start = end + 1;
  }
  const events = sum(y);
  const nonEvents = y.length - events;
  if (events === 0 || nonEvents === 0) return null;
  const rankSum = sum(y.map((label, i) => (label === 1 ? ranks[i] : 0)));
  return (rankSum - (events * (events + 1)) / 2) / (events * nonEvents);
}

const brier = (y, p) => mean(y.map((label, i) => (p[i] - label) ** 2));

// Newton-Raphson with step halving on the log-likelihood of logit P(y=1) = a + b * x, where b is fixed at 1 and x is
// the offset (intercept-only) or both are free (line). Plain loops: this runs hundreds of times inside bootstraps.
function logLikelihood(y, x, a, b) {
  let total = 0;
  for (let i = 0; i < y.length; i += 1) {
    const z = a + b * x[i];
    total += y[i] * z - Math.log1p(Math.exp(-Math.abs(z))) - Math.max(z, 0);
  }
  return total;
}

function newtonStep(y, x, a, b, free) {
  let g0 = 0;
  let g1 = 0;
  let h00 = 0;
  let h01 = 0;
  let h11 = 0;
  for (let i = 0; i < y.length; i += 1) {
    const p = sigmoid(a + b * x[i]);
    const r = y[i] - p;
    const w = p * (1 - p);
    g0 += r;
    g1 += r * x[i];
    h00 += w;
    h01 += w * x[i];
    h11 += w * x[i] * x[i];
  }
  if (!free) return Math.abs(h00) < 1e-12 ? null : { da: g0 / h00, db: 0 };
  const det = h00 * h11 - h01 * h01;
  if (Math.abs(det) < 1e-12) return null;
  return { da: (h11 * g0 - h01 * g1) / det, db: (h00 * g1 - h01 * g0) / det };
}

// `free` false: only the intercept moves and the slope stays at its start value of 1.
function newton(y, x, free) {
  let a = 0;
  let b = 1;
  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration += 1) {
    const step = newtonStep(y, x, a, b, free);
    if (!step) return null;
    const before = logLikelihood(y, x, a, b);
    let scale = 1;
    while (logLikelihood(y, x, a + scale * step.da, b + scale * step.db) < before - 1e-12 && scale > 1e-4) scale /= 2;
    a += scale * step.da;
    b += scale * step.db;
    if (!Number.isFinite(a) || !Number.isFinite(b) || Math.abs(a) > SHIFT_LIMIT * 5 || Math.abs(b) > SHIFT_LIMIT * 5) return null;
    if (Math.max(Math.abs(scale * step.da), Math.abs(scale * step.db)) < TOLERANCE) return { intercept: a, slope: b };
  }
  return null;
}

/** Calibration intercept: the logit shift that matches the mean prediction to the event rate (slope fixed at 1). */
function calibrationIntercept(y, p) {
  if (y.length === 0 || sum(y) === 0 || sum(y) === y.length) return null;
  const fit = newton(y, p.map(logit), false);
  return fit ? fit.intercept : null;
}

/** Calibration slope and intercept from logistic regression of the outcome on logit(p). Null when it cannot be fitted. */
function calibrationLine(y, p) {
  if (y.length === 0 || sum(y) === 0 || sum(y) === y.length) return null;
  return newton(y, p.map(logit), true);
}

/** The logit adjustment of one kind fitted to (y, p): { intercept, slope } with slope 1 for the intercept-only kind. */
function fitAdjustment(y, p, kind) {
  if (kind === "intercept") {
    const a = calibrationIntercept(y, p);
    return a == null ? null : { intercept: a, slope: 1 };
  }
  return calibrationLine(y, p);
}

/** logit(p') = intercept + slope * logit(p) */
const applyAdjustment = (p, { intercept, slope }) => sigmoid(intercept + slope * logit(p));

/** Percentile with linear interpolation (numpy's default). */
function percentile(sorted, q) {
  if (sorted.length === 0) return null;
  const position = (sorted.length - 1) * q;
  const low = Math.floor(position);
  const high = Math.ceil(position);
  return sorted[low] + (sorted[high] - sorted[low]) * (position - low);
}

/**
 * Percentile bootstrap interval of `statistic(y, p)`, resampling patients. Resamples with a single class are skipped.
 * @returns {{low: number, high: number, level: number, draws: number}|null}
 */
function bootstrapInterval(y, p, statistic, { repeats = 300, seed = 11, level = 0.95 } = {}) {
  const rng = makeRng(seed);
  const values = [];
  for (let r = 0; r < repeats; r += 1) {
    const index = Array.from({ length: y.length }, () => Math.floor(rng() * y.length));
    const ys = index.map((i) => y[i]);
    const events = sum(ys);
    if (events === 0 || events === ys.length) continue;
    const value = statistic(ys, index.map((i) => p[i]));
    if (Number.isFinite(value)) values.push(value);
  }
  if (values.length < repeats / 2) return null;
  values.sort((a, b) => a - b);
  const tail = (1 - level) / 2;
  return { low: percentile(values, tail), high: percentile(values, 1 - tail), level, draws: values.length };
}

/** Equal-frequency bins of predicted risk: size, mean prediction, observed rate. */
function reliabilityBins(y, p, bins) {
  const order = y.map((_, i) => i).sort((a, b) => p[a] - p[b]);
  const rows = [];
  for (let b = 0; b < bins; b += 1) {
    const chunk = order.slice(Math.floor((b * order.length) / bins), Math.floor(((b + 1) * order.length) / bins));
    if (chunk.length === 0) continue;
    rows.push({
      n: chunk.length,
      events: sum(chunk.map((i) => y[i])),
      meanPredicted: round(mean(chunk.map((i) => p[i]))),
      observed: round(mean(chunk.map((i) => y[i]))),
    });
  }
  return rows;
}

// Stratified fold assignment: events and non-events are shuffled separately and dealt out in turn.
function stratifiedFolds(y, folds, seed) {
  const rng = makeRng(seed);
  const assignment = new Array(y.length);
  [1, 0].forEach((label) => {
    const rows = y.map((v, i) => (v === label ? i : -1)).filter((i) => i >= 0);
    for (let i = rows.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      [rows[i], rows[j]] = [rows[j], rows[i]];
    }
    rows.forEach((row, k) => {
      assignment[row] = k % folds;
    });
  });
  return assignment;
}

/**
 * Cross-validated effect of a recalibration: the adjustment is fitted on the other folds and applied to the held-out
 * fold, so the pooled numbers are not flattered by fitting and checking on the same patients.
 * @returns {{brierBefore, brierAfter, interceptBefore, interceptAfter, slopeAfter, folds}|null}
 */
function crossValidateAdjustment(y, p, kind, { folds = 5, seed = 7 } = {}) {
  const assignment = stratifiedFolds(y, folds, seed);
  const adjusted = new Array(y.length);
  for (let f = 0; f < folds; f += 1) {
    const train = y.map((_, i) => i).filter((i) => assignment[i] !== f);
    const fit = fitAdjustment(train.map((i) => y[i]), train.map((i) => p[i]), kind);
    if (!fit) return null;
    y.forEach((_, i) => {
      if (assignment[i] === f) adjusted[i] = applyAdjustment(p[i], fit);
    });
  }
  const line = calibrationLine(y, adjusted);
  return {
    brierBefore: round(brier(y, p), 4),
    brierAfter: round(brier(y, adjusted), 4),
    interceptBefore: round(calibrationIntercept(y, p)),
    interceptAfter: round(calibrationIntercept(y, adjusted)),
    slopeBefore: round(calibrationLine(y, p)?.slope),
    slopeAfter: round(line?.slope),
    folds,
  };
}

module.exports = {
  MIN_EVENTS_FOR_METRICS,
  makeRng,
  logit,
  sigmoid,
  mean,
  round,
  reportable,
  auroc,
  brier,
  calibrationIntercept,
  calibrationLine,
  fitAdjustment,
  applyAdjustment,
  bootstrapInterval,
  reliabilityBins,
  crossValidateAdjustment,
};
