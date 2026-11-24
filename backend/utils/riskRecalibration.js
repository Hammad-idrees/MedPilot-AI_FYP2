// Proposes a local recalibration of a model's probabilities from shadow-mode outcomes: logit(p') = intercept + slope * logit(p).
//
// Sample sizes. Intercept-only (calibration-in-the-large) needs at least 100 patients with a later abnormal result and 100 with none
// (the counts keep the names "confirmed" and "notConfirmed" for API compatibility). Intercept and slope together need at
// least 200 of each.
//
// Where the numbers come from, stated plainly: NONE of the papers below is about model UPDATING (recalibration). They are
// about the sample needed to VALIDATE a model, that is to estimate its calibration and discrimination precisely, and the
// 100 + 100 floor is borrowed from that validation literature, not an updating-specific citation. Updating-specific
// sample-size guidance (for example Su et al. 2018) was searched for and not found. What was read (abstracts, and the
// full text for some):
//   - Collins, Ogundimu and Altman, Statistics in Medicine 2016;35:214: an external validation set needs at least 100
//     events and ideally 200 or more (events only; the criterion is the precision of the validation estimates).
//   - Vergouwe et al., Journal of Clinical Epidemiology 2005;58:475: at least 100 events and 100 non-events in an
//     external validation sample, a power argument (about 111 events to detect predictions 1.5 times too high on the
//     odds scale).
//   - Snell et al., Journal of Clinical Epidemiology 2021;135:79-89: more than 200 events and non-events are often
//     needed for precise calibration estimates, and the calculation should be tailored to the setting.
//   - Riley et al., BMJ 2024;384:e074821: 200 events and 200 non-events is the common rule of thumb for calibration
//     curves (100 + 100 for the c-statistic and the calibration slope), fixed rules are problematic, and tailored
//     calculations are given (for example 408 events for a calibration slope confidence interval of width 0.3).
// For updating itself: Steyerberg et al., Statistics in Medicine 2004;23:2567, supports preferring a parsimonious update
// (intercept only) at small samples but gives no number, and Janssen et al., Journal of Clinical Epidemiology 2008;61:76,
// found that simple recalibration works about as well as full revision.
// What the arithmetic says: with the slope fixed at 1 the standard error of the intercept is sqrt(1/events + 1/non-events),
// so the 95% interval of the shift is about +/-0.51 logits at 30 + 30 (odds off by a factor of 1.66 either way), +/-0.28
// at 100 + 100 (factor 1.32) and +/-0.20 at 200 + 200 (factor 1.22). 30 + 30 was therefore too imprecise to justify
// changing the scores doctors see, and the previous 30 + 30 floor had no published support. 200 is a floor for adjusting
// the slope, not a guarantee: tailored calculations often need 400 or more events. The bootstrap intervals shown with each
// proposal remain the honest measure of how precise a fit is.
//
// A later abnormal test is not a diagnosis (ADA requires confirmation, KDIGO requires abnormality for at least 3 months),
// so the "events" here overstate true disease and a recalibration fitted to them inherits that bias.
//
// The fit is made on the model's raw probabilities. The before and after numbers on the same patients are APPARENT
// (in-sample) and therefore flattering; the cross-validated numbers fit on some patients and score the others.

const m = require("./riskMetrics");
const { isUsableAdjustment } = require("./riskAdjustment");

const INTERCEPT_MIN_EACH = 100;
const SLOPE_MIN_EACH = 200;
const KINDS = ["intercept", "intercept_slope"];

/** What can be proposed with this many patients, and the reason when nothing can. */
function eligibility(confirmed, notConfirmed) {
  const smaller = Math.min(confirmed, notConfirmed);
  const counts = { confirmed, notConfirmed };
  const requirements = { intercept: INTERCEPT_MIN_EACH, intercept_slope: SLOPE_MIN_EACH };
  if (smaller >= SLOPE_MIN_EACH) return { counts, requirements, kinds: KINDS, reason: null };
  if (smaller >= INTERCEPT_MIN_EACH) {
    return { counts, requirements, kinds: ["intercept"], reason: `A slope adjustment needs at least ${SLOPE_MIN_EACH} patients with a later abnormal result and ${SLOPE_MIN_EACH} with none (${confirmed} and ${notConfirmed} so far); only an intercept adjustment is possible.` };
  }
  return {
    counts,
    requirements,
    kinds: [],
    reason: `A recalibration needs at least ${INTERCEPT_MIN_EACH} patients with a later abnormal result and ${INTERCEPT_MIN_EACH} with none, all with follow-up (${confirmed} and ${notConfirmed} so far).`,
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
