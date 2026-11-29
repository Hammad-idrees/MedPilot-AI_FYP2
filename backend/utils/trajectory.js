// Trajectories: where a measurement has been heading, from the results already in the record.
//
// The slope is a Theil-Sen estimate (the median of the slopes between every pair of readings), which a single
// odd result cannot drag. Its 95% interval is Sen's (1968) rank-based interval, the same one scipy's theilslopes
// reports, so it needs no distributional assumption. Everything here is a straight line through past results.
// It is not a prediction of what a treatment will do, and the interval covers the uncertainty of the slope only.
// Too little data gives "insufficient_data" with the reason, never a guessed number.

const DAY_MS = 24 * 60 * 60 * 1000;
const DAYS_PER_YEAR = 365.25;
const MONTHS_PER_YEAR = 12;
const MIN_POINTS = 3;
const MIN_DISTINCT_DAYS = 3;
const MIN_SPAN_DAYS = 180;
const MAX_HORIZON_YEARS = 10;
const PROJECTION_MONTHS = 12;
// two-sided 95% normal quantile
const Z_95 = 1.959963984540054;

const round = (n, places = 2) => Math.round(n * 10 ** places) / 10 ** places;
const isNumber = (v) => typeof v === "number" && Number.isFinite(v);

/** Rounds half to even, as numpy does, so the rank positions match the reference implementation. */
function roundHalfEven(n) {
  const floor = Math.floor(n);
  const diff = n - floor;
  if (diff < 0.5) return floor;
  if (diff > 0.5) return floor + 1;
  return floor % 2 === 0 ? floor : floor + 1;
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/** Valid readings only, oldest first. Anything without a finite value or a real date is dropped. */
function toPoints(series) {
  if (!Array.isArray(series)) return [];
  return series
    .map((entry) => ({ time: new Date(entry?.date).getTime(), value: entry?.value }))
    .filter((p) => Number.isFinite(p.time) && isNumber(p.value))
    .sort((a, b) => a.time - b.time);
}

const tiePenalty = (values) => {
  const counts = new Map();
  values.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  return [...counts.values()].reduce((sum, k) => sum + k * (k - 1) * (2 * k + 5), 0);
};

/** Slope and its 95% interval, per unit of x. Needs at least two distinct x values. */
function theilSen(xs, ys) {
  const slopes = [];
  for (let i = 0; i < xs.length; i += 1) {
    for (let j = i + 1; j < xs.length; j += 1) {
      if (xs[j] > xs[i]) slopes.push((ys[j] - ys[i]) / (xs[j] - xs[i]));
    }
  }
  slopes.sort((a, b) => a - b);
  const slope = median(slopes);
  const intercept = median(ys) - slope * median(xs);

  const n = ys.length;
  const variance = (n * (n - 1) * (2 * n + 5) - tiePenalty(xs) - tiePenalty(ys)) / 18;
  const sigma = Math.sqrt(Math.max(variance, 0));
  const count = slopes.length;
  const upper = Math.min(roundHalfEven((count + Z_95 * sigma) / 2), count - 1);
  const lower = Math.max(roundHalfEven((count - Z_95 * sigma) / 2) - 1, 0);
  return { slope, intercept, interval: [slopes[lower], slopes[upper]] };
}

const insufficient = (reason, extra = {}) => ({
  status: "insufficient_data",
  reason,
  slopePerYear: null,
  intervalPerYear: null,
  projection: null,
  ...extra,
});

const addDays = (time, days) => new Date(time + days * DAY_MS).toISOString();
const dayOf = (time) => new Date(time).toISOString().slice(0, 10);

/**
 * Fits a straight line through a dated series.
 * @param {Array<{date: string|Date, value: number}>} series any order
 * @returns {{status: "ok"|"insufficient_data", reason?: string, trend?: "rising"|"falling"|"no_clear_trend",
 *   slopePerYear: number|null, intervalPerYear: [number, number]|null, nPoints: number, spanDays: number,
 *   lastDate?: string, lastValue?: number, fittedAtLast?: number, projection: object|null}}
 */
function fitTrajectory(series) {
  const points = toPoints(series);
  const nPoints = points.length;
  const spanDays = nPoints ? Math.round((points[nPoints - 1].time - points[0].time) / DAY_MS) : 0;
  const base = { nPoints, spanDays };
  const distinctDays = new Set(points.map((p) => dayOf(p.time))).size;

  if (nPoints < MIN_POINTS) return insufficient(`Needs at least ${MIN_POINTS} results; ${nPoints} recorded.`, base);
  if (distinctDays < MIN_DISTINCT_DAYS) return insufficient(`Needs results from at least ${MIN_DISTINCT_DAYS} different days.`, base);
  if (spanDays < MIN_SPAN_DAYS) return insufficient(`Needs results spread over at least ${MIN_SPAN_DAYS} days; these span ${spanDays}.`, base);

  const first = points[0].time;
  const xs = points.map((p) => (p.time - first) / DAY_MS / DAYS_PER_YEAR);
  const ys = points.map((p) => p.value);
  const { slope, intercept, interval } = theilSen(xs, ys);

  const last = points[nPoints - 1];
  const lastX = xs[nPoints - 1];
  const fittedAtLast = intercept + slope * lastX;
  const excludesZero = interval[0] > 0 || interval[1] < 0;
  const trend = !excludesZero ? "no_clear_trend" : slope > 0 ? "rising" : "falling";

  const horizonYears = PROJECTION_MONTHS / MONTHS_PER_YEAR;
  const projection = {
    months: PROJECTION_MONTHS,
    date: addDays(last.time, horizonYears * DAYS_PER_YEAR),
    value: round(fittedAtLast + slope * horizonYears),
    valueRange: [round(fittedAtLast + interval[0] * horizonYears), round(fittedAtLast + interval[1] * horizonYears)],
  };

  return {
    status: "ok",
    trend,
    slopePerYear: slope,
    intervalPerYear: interval,
    nPoints,
    spanDays,
    firstDate: new Date(first).toISOString(),
    lastDate: new Date(last.time).toISOString(),
    lastValue: last.value,
    fittedAtLast,
    projection,
  };
}

const crossed = (value, threshold, direction) => (direction === "below" ? value <= threshold : value >= threshold);

/** Years until a line with `slope` going through `fitted` reaches `threshold`; infinite when it never does. */
const yearsToReach = (fitted, slope, threshold) => {
  if (slope === 0) return Infinity;
  const years = (threshold - fitted) / slope;
  return years < 0 ? Infinity : years;
};

const notTrending = (reason) => ({ status: "not_trending_towards", reason, months: null, monthsRange: null, date: null });

/**
 * When the trend would reach a threshold, with a range from the slope interval.
 * @param {Array} series dated values, any order
 * @param {number} threshold
 * @param {"below"|"above"} direction "below": the value falls to the threshold; "above": it rises to it
 * @returns {{status: string, reason?: string, months: number|null, monthsRange: [number, number|null]|null, date: string|null}}
 *   status is one of insufficient_data, already_beyond, not_trending_towards, beyond_horizon, reaches.
 *   The upper end of monthsRange is null when the flattest plausible slope never gets there.
 */
function timeToThreshold(series, threshold, direction) {
  const fit = fitTrajectory(series);
  if (fit.status !== "ok") return { status: "insufficient_data", reason: fit.reason, months: null, monthsRange: null, date: null };
  if (crossed(fit.lastValue, threshold, direction)) {
    return { status: "already_beyond", reason: "The latest result is already past this value.", months: 0, monthsRange: null, date: fit.lastDate };
  }

  if (fit.trend === "no_clear_trend") return notTrending("The results show no clear trend: a flat line fits them as well as a sloped one.");
  const toward = direction === "below" ? fit.slopePerYear < 0 : fit.slopePerYear > 0;
  if (!toward) return notTrending("The results are moving away from this value.");

  const years = yearsToReach(fit.fittedAtLast, fit.slopePerYear, threshold);
  // the steepest slope in the interval gives the earliest date, the flattest the latest
  // (both ends of the interval share the slope's sign here, because the interval excludes zero)
  const byPace = [...fit.intervalPerYear].sort((a, b) => Math.abs(b) - Math.abs(a));
  const [steep, flat] = byPace;
  const earliest = yearsToReach(fit.fittedAtLast, steep, threshold);
  const latest = yearsToReach(fit.fittedAtLast, flat, threshold);

  if (years > MAX_HORIZON_YEARS) {
    return { status: "beyond_horizon", reason: `At this pace it would take more than ${MAX_HORIZON_YEARS} years.`, months: null, monthsRange: null, date: null };
  }
  const toMonths = (y) => (Number.isFinite(y) ? Math.round(y * MONTHS_PER_YEAR) : null);
  return {
    status: "reaches",
    months: toMonths(years),
    monthsRange: [toMonths(earliest), toMonths(latest)],
    date: addDays(new Date(fit.lastDate).getTime(), years * DAYS_PER_YEAR),
  };
}

module.exports = {
  MIN_POINTS,
  MIN_SPAN_DAYS,
  MAX_HORIZON_YEARS,
  PROJECTION_MONTHS,
  toPoints,
  theilSen,
  fitTrajectory,
  timeToThreshold,
};
