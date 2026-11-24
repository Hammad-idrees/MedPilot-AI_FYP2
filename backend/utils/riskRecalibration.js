// Proposes a local recalibration of a model's probabilities from shadow-mode outcomes: logit(p') = intercept + slope * logit(p).
//
// Sample sizes. Intercept-only (calibration-in-the-large) needs at least 30 confirmed and 30 not confirmed. That minimum is
// a pragmatic floor chosen for this project, not a published figure. Intercept and slope together need at least 200 of
// each. Published guidance for validating or checking the calibration of a prediction model: Collins, Ogundimu and Altman
// (Statistics in Medicine 2016) conclude at least 100 events and ideally 200 or more; Vergouwe et al. (J Clin Epidemiol 2005)
// are cited for 100 events and 100 non-events; Snell et al. (2021) and Riley et al. (BMJ 2024) say 200 events and 200
// non-events are often needed for precise calibration estimates and that fixed rules of thumb are only a starting point.
// Verified 2026-11-24 from search-result summaries of those papers, not from the papers themselves (the Vergouwe paper
// was not found directly). Treat 200 as a floor for adjusting the slope, not a guarantee of precision; the bootstrap
// intervals shown with each proposal are the honest measure of how precise a fit is.
//
// The fit is made on the model's raw probabilities. The before and after numbers on the same patients are APPARENT
// (in-sample) and therefore flattering; the cross-validated numbers fit on some patients and score the others.

const m = require("./riskMetrics");
const { isUsableAdjustment } = require("./riskAdjustment");

const INTERCEPT_MIN_EACH = 30;
const SLOPE_MIN_EACH = 200;
const KINDS = ["intercept", "intercept_slope"];

/** What can be proposed with this many patients, and the reason when nothing can. */
function eligibility(confirmed, notConfirmed) {
  const smaller = Math.min(confirmed, notConfirmed);
  const counts = { confirmed, notConfirmed };
  const requirements = { intercept: INTERCEPT_MIN_EACH, intercept_slope: SLOPE_MIN_EACH };
  if (smaller >= SLOPE_MIN_EACH) return { counts, requirements, kinds: KINDS, reason: null };
  if (smaller >= INTERCEPT_MIN_EACH) {
    return { counts, requirements, kinds: ["intercept"], reason: `A slope adjustment needs at least ${SLOPE_MIN_EACH} confirmed and ${SLOPE_MIN_EACH} not confirmed (${confirmed} and ${notConfirmed} so far); only an intercept adjustment is possible.` };
  }
  return {
    counts,
    requirements,
    kinds: [],
    reason: `A recalibration needs at least ${INTERCEPT_MIN_EACH} confirmed and ${INTERCEPT_MIN_EACH} not confirmed patients with follow-up (${confirmed} and ${notConfirmed} so far).`,
  };
}

function summarise(y, p) {
  const line = m.calibrationLine(y, p);
  return {
    meanPredicted: m.round(m.mean(p)),
    observedRate: m.round(m.mean(y)),
    calibrationIntercept: m.round(m.calibrationIntercept(y, p)),
    calibrationSlope: m.round(line?.slope),
    brier: m.round(m.brier(y, p), 4),
  };
}

function fitInterval(y, p, kind) {
  const draws = (pick) => (ys, ps) => {
    const fit = m.fitAdjustment(ys, ps, kind);
    return fit ? pick(fit) : null;
  };
  const wrap = (ci) => (ci ? { low: m.round(ci.low), high: m.round(ci.high), level: ci.level } : null);
  return {
    intercept: wrap(m.bootstrapInterval(y, p, draws((f) => f.intercept), { seed: 23 })),
    ...(kind === "intercept_slope" ? { slope: wrap(m.bootstrapInterval(y, p, draws((f) => f.slope), { seed: 29 })) } : {}),
  };
}

/**
 * @param {Array<{y: 0|1, raw: number}>} samples one per patient with follow-up
 * @param {{kind?: "intercept"|"intercept_slope"}} [options] defaults to the richest kind the data allow
 * @returns {{ok: false, reason: string, eligibility: object}|{ok: true, kind: string, intercept: number, slope: number,
 *   interval: object, apparent: {before: object, after: object}, crossValidated: object|null, counts: object, eligibility: object}}
 */
function proposeRecalibration(samples, { kind } = {}) {
  const y = samples.map((s) => s.y);
  const p = samples.map((s) => s.raw);
  const confirmed = y.reduce((s, v) => s + v, 0);
  const fit = eligibility(confirmed, y.length - confirmed);

  if (fit.kinds.length === 0) return { ok: false, reason: fit.reason, eligibility: fit };
  const chosen = kind ?? fit.kinds[fit.kinds.length - 1];
  if (!KINDS.includes(chosen)) return { ok: false, reason: `Unknown kind "${String(chosen).slice(0, 30)}"; use ${KINDS.join(" or ")}.`, eligibility: fit };
  if (!fit.kinds.includes(chosen)) {
    return { ok: false, reason: fit.reason, eligibility: fit };
  }

  const adjustment = m.fitAdjustment(y, p, chosen);
  if (!adjustment || !isUsableAdjustment(adjustment)) {
    return { ok: false, reason: "The adjustment could not be fitted reliably (the predictions may be constant or separate the outcomes perfectly).", eligibility: fit };
  }
  const adjusted = p.map((v) => m.applyAdjustment(v, adjustment));
  return {
    ok: true,
    kind: chosen,
    intercept: adjustment.intercept,
    slope: adjustment.slope,
    interval: fitInterval(y, p, chosen),
    apparent: { before: summarise(y, p), after: summarise(y, adjusted) },
    crossValidated: m.crossValidateAdjustment(y, p, chosen),
    counts: { n: y.length, confirmed, notConfirmed: y.length - confirmed },
    eligibility: fit,
  };
}

module.exports = { proposeRecalibration, eligibility, INTERCEPT_MIN_EACH, SLOPE_MIN_EACH, KINDS };
