// Applies an active local recalibration to the model's probabilities: logit(p') = intercept + slope * logit(p).
// The map is monotone (slope > 0), so an interval's ends stay in order and still surround the adjusted score.
// It touches the model score only: guideline and published-score categories never pass through here, and the
// cross-check model beside each score is left as the engine returned it.

const { applyAdjustment } = require("./riskMetrics");

const MAX_ABS_INTERCEPT = 10;
const MAX_SLOPE = 5;

/** True for a usable adjustment: finite numbers, positive slope, and values small enough to be a calibration shift. */
const isUsableAdjustment = (adjustment) =>
  Boolean(adjustment) &&
  Number.isFinite(adjustment.intercept) &&
  Number.isFinite(adjustment.slope) &&
  adjustment.slope > 0 &&
  adjustment.slope <= MAX_SLOPE &&
  Math.abs(adjustment.intercept) <= MAX_ABS_INTERCEPT;

const mapInterval = (interval, adjustment) =>
  interval ? { ...interval, low: applyAdjustment(interval.low, adjustment), high: applyAdjustment(interval.high, adjustment) } : interval;

/**
 * One engine result with the adjustment applied. The original probability and interval are kept beside the new ones.
 * Results that are not "ok", or an unusable adjustment, are returned unchanged.
 */
function adjustResult(result, recalibration) {
  if (!result || result.status !== "ok" || !isUsableAdjustment(recalibration)) return result;
  return {
    ...result,
    rawProbability: result.probability,
    rawProbabilityInterval: result.probabilityInterval ?? null,
    probability: applyAdjustment(result.probability, recalibration),
    probabilityInterval: mapInterval(result.probabilityInterval, recalibration),
    imputationRange: mapInterval(result.imputationRange, recalibration),
    locallyAdjusted: true,
    recalibration: { id: recalibration.id, kind: recalibration.kind, intercept: recalibration.intercept, slope: recalibration.slope },
  };
}

/**
 * @param {Array} results engine results (each has `condition`)
 * @param {Object<string, {id: number, kind: string, intercept: number, slope: number}>} activeByCondition
 */
const applyRecalibrations = (results, activeByCondition = {}) => results.map((result) => adjustResult(result, activeByCondition[result?.condition]));

module.exports = { adjustResult, applyRecalibrations, isUsableAdjustment };
