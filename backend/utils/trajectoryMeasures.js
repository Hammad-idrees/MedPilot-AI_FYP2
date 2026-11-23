// Which measurements get a trajectory, the thresholds that matter for each, and the plain-language statement.
// The maths is in trajectory.js; this file only decides what to fit and how to say it.

const { egfrCkdEpi2021 } = require("./guidelines");
const { ageInYears } = require("./labFlagging");
const { fitTrajectory, timeToThreshold } = require("./trajectory");

const DAY_MS = 24 * 60 * 60 * 1000;
const STALE_AFTER_DAYS = 365;

const CAVEAT =
  "This is a straight-line extrapolation of past results. It is not a prediction of how treatment or lifestyle changes will affect them, " +
  "and the range reflects the uncertainty of the slope only.";

const EGFR_UNIT = "mL/min/1.73 m2";

/** Each measure: how to pull its series from the patient's facts, its thresholds, and which direction is worse. */
const MEASURES = [
  {
    key: "egfr",
    label: "eGFR",
    unit: EGFR_UNIT,
    adverse: "falling",
    triageWeight: 15,
    thresholds: [
      { value: 60, direction: "below", meaning: "the G3 range" },
      { value: 30, direction: "below", meaning: "the G4 range" },
      { value: 15, direction: "below", meaning: "the G5 range" },
    ],
  },
  {
    key: "hba1c",
    label: "HbA1c",
    unit: "%",
    adverse: "rising",
    triageWeight: 12,
    thresholds: [
      { value: 6.5, direction: "above", meaning: "the diabetes range" },
      { value: 8, direction: "above", meaning: "poor control" },
    ],
  },
  {
    key: "systolicBp",
    label: "Systolic blood pressure",
    unit: "mmHg",
    adverse: "rising",
    triageWeight: 8,
    thresholds: [{ value: 140, direction: "above", meaning: "the stage 2 range" }],
  },
  { key: "weight", label: "Weight", unit: "kg", adverse: null, triageWeight: 0, thresholds: [] },
];

/** Result dates and values for one measure, from the facts (oldest first). Returns { series } or { problem }. */
function seriesFor(key, facts) {
  if (key === "egfr") {
    const readings = facts.labs.CREAT ?? [];
    if (readings.length === 0) return { series: [] };
    const series = readings
      .map((r) => ({ date: r.date, value: egfrCkdEpi2021({ creatinine: r.value, age: ageInYears(facts.patient.dateOfBirth, new Date(r.date)), gender: facts.patient.gender }) }))
      .filter((p) => p.value != null);
    return series.length ? { series } : { problem: "eGFR cannot be calculated: the patient's sex is not recorded." };
  }
  if (key === "hba1c") return { series: facts.labs.HBA1C ?? [] };
  if (key === "systolicBp") return { series: facts.bp.map((r) => ({ date: r.date, value: r.systolic })) };
  return { series: facts.weight };
}

/** Rounds to two significant figures, so "5" and "0.43" read naturally. */
const approx = (n) => String(Number(Math.abs(n).toPrecision(2)));

const rangeText = ([low, high]) => (high == null ? `${low} or more` : low === high ? `${low}` : `${low}-${high}`);

function slopeText(measure, fit) {
  const [low, high] = fit.intervalPerYear;
  const basis = `${fit.nPoints} results over ${(fit.spanDays / 365.25).toFixed(1)} years`;
  if (fit.trend === "no_clear_trend") {
    const signed = (n) => `${n > 0 ? "+" : ""}${n.toFixed(1)}`;
    return `${measure.label} shows no clear trend (${basis}; the slope could be anywhere from ${signed(low)} to ${signed(high)} ${measure.unit} per year).`;
  }
  const verb = fit.trend === "falling" ? "falling" : "rising";
  return `${measure.label} is ${verb} about ${approx(fit.slopePerYear)} ${measure.unit} per year (${basis}; range ${approx(Math.min(Math.abs(low), Math.abs(high)))} to ${approx(Math.max(Math.abs(low), Math.abs(high)))} per year).`;
}

function thresholdText(measure, threshold, result) {
  const verb = threshold.direction === "below" ? "fall below" : "reach";
  if (result.status === "already_beyond") return `Already ${threshold.direction === "below" ? "below" : "at or above"} ${threshold.value} (${threshold.meaning}).`;
  if (result.status !== "reaches") return null;
  const months = result.months === 0 ? "now" : `in roughly ${result.months} month${result.months === 1 ? "" : "s"}`;
  return `At this pace it may ${verb} ${threshold.value} ${months} (range ${rangeText(result.monthsRange)} months).`;
}

function evaluateThresholds(measure, series) {
  return measure.thresholds.map((threshold) => {
    const result = timeToThreshold(series, threshold.value, threshold.direction);
    return { value: threshold.value, direction: threshold.direction, meaning: threshold.meaning, ...result, text: thresholdText(measure, threshold, result) };
  });
}

function statementFor(measure, fit, thresholds) {
  const slope = slopeText(measure, fit);
  const next = thresholds.filter((t) => t.status === "reaches").sort((a, b) => a.months - b.months)[0];
  return next ? `${slope} ${next.text}` : slope;
}

function buildMeasure(measure, facts, now) {
  const { series, problem } = seriesFor(measure.key, facts);
  const base = { key: measure.key, label: measure.label, unit: measure.unit, series, caveat: CAVEAT };
  if (problem) return { ...base, status: "insufficient_data", reason: problem, thresholds: [], statement: null, adverse: false, fit: null };

  const fit = fitTrajectory(series);
  if (fit.status !== "ok") {
    return { ...base, status: "insufficient_data", reason: fit.reason, nPoints: fit.nPoints, spanDays: fit.spanDays, thresholds: [], statement: null, adverse: false, fit: null };
  }
  const thresholds = evaluateThresholds(measure, series);
  const stale = (now - new Date(fit.lastDate)) / DAY_MS > STALE_AFTER_DAYS;
  return {
    ...base,
    status: "ok",
    trend: fit.trend,
    adverse: measure.adverse != null && fit.trend === measure.adverse,
    triageWeight: measure.triageWeight,
    stale,
    fit: {
      slopePerYear: fit.slopePerYear,
      intervalPerYear: fit.intervalPerYear,
      nPoints: fit.nPoints,
      spanDays: fit.spanDays,
      firstDate: fit.firstDate,
      lastDate: fit.lastDate,
      fittedAtLast: fit.fittedAtLast,
      projection: fit.projection,
    },
    thresholds,
    statement: statementFor(measure, fit, thresholds),
  };
}

/**
 * @param {{patient: {dateOfBirth: Date, gender: string}, labs: object, bp: Array, weight: Array}} facts
 * @param {Date} now injected clock
 */
function buildTrajectories(facts, now) {
  return { caveat: CAVEAT, measures: MEASURES.map((measure) => buildMeasure(measure, facts, now)) };
}

module.exports = { MEASURES, CAVEAT, buildTrajectories };
