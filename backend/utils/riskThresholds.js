// Clinic risk settings: model-score bands per condition, care-gap intervals and the outcome follow-up window.
// Pure functions. Every value is checked against hard bounds here, on the server, whatever the screen allows.
//
// The bands apply ONLY to the model's own score. Guideline-driven and published-score categories are never read from
// here, and the merge in utils/riskReport.js still takes the more severe category, so a lower band can never make a
// guideline-flagged result less severe.

const { CARE_GAP_RULES } = require("../data/careGapRules");

const DEFAULT_MEDIUM_FROM = 0.3;
const DEFAULT_HIGH_FROM = 0.6;
const BAND_CONDITIONS = ["diabetes", "heart", "kidney"];

const BOUNDS = Object.freeze({
  mediumFrom: { min: 0.1, max: 0.5 },
  highFrom: { min: 0.3, max: 0.9 },
  minGap: 0.1, // highFrom must be at least this far above mediumFrom
  careGapDays: { min: 30, max: 730, maxTimesDefault: 2 },
  followUpWindowDays: { min: 30, max: 730 },
  defaultFollowUpWindowDays: 90,
  reason: { min: 3, max: 500 },
});

const DEFAULT_BAND = Object.freeze({ mediumFrom: DEFAULT_MEDIUM_FROM, highFrom: DEFAULT_HIGH_FROM });
const DEFAULT_BANDS = Object.freeze(Object.fromEntries(BAND_CONDITIONS.map((key) => [key, DEFAULT_BAND])));

/**
 * Rules whose interval can be changed, with the shipped default in days. For a stage-aware rule (stageIntervals, for
 * example egfr-declining-recheck) the default is its base interval, the one used at the mildest GFR category (365 days);
 * the "never more than 2 times the default" ceiling applies to that base. An override changes the base only: the shorter
 * KDIGO stage intervals still apply below it, so a clinic can shorten but never loosen the stage minimum.
 */
const ADJUSTABLE_RULES = Object.freeze(
  Object.fromEntries(CARE_GAP_RULES.filter((rule) => rule.evaluator === "interval").map((rule) => [rule.id, rule.maxIntervalDays])),
);

const hundredths = (n) => Math.round(n * 100);
const isCleanFraction = (n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n * 100 - hundredths(n)) < 1e-9;
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

/** The settings used when nothing has ever been saved: today's constants, version 0. */
const defaultSettings = () => ({
  version: 0,
  bands: Object.fromEntries(BAND_CONDITIONS.map((key) => [key, { ...DEFAULT_BAND }])),
  careGapIntervals: {},
  followUpWindowDays: BOUNDS.defaultFollowUpWindowDays,
  updatedAt: null,
  updatedById: null,
});

/** The band for one condition; conditions without a model use today's constants. */
const bandFor = (bands, key) => bands?.[key] ?? DEFAULT_BAND;

function bandErrors(condition, band) {
  const label = `${condition} band`;
  const { mediumFrom, highFrom } = band;
  const errors = [];
  if (!isCleanFraction(mediumFrom)) errors.push(`${label}: mediumFrom must be a number with at most two decimals`);
  if (!isCleanFraction(highFrom)) errors.push(`${label}: highFrom must be a number with at most two decimals`);
  if (errors.length) return errors;
  const { mediumFrom: m, highFrom: h } = BOUNDS;
  if (hundredths(mediumFrom) < hundredths(m.min) || hundredths(mediumFrom) > hundredths(m.max)) errors.push(`${label}: mediumFrom must be between ${m.min} and ${m.max}`);
  if (hundredths(highFrom) < hundredths(h.min) || hundredths(highFrom) > hundredths(h.max)) errors.push(`${label}: highFrom must be between ${h.min} and ${h.max}`);
  if (hundredths(highFrom) < hundredths(mediumFrom) + hundredths(BOUNDS.minGap)) errors.push(`${label}: highFrom must be at least ${BOUNDS.minGap} above mediumFrom`);
  return errors;
}

function intervalErrors(ruleId, days) {
  const base = ADJUSTABLE_RULES[ruleId];
  if (base === undefined) return [`care-gap interval: "${String(ruleId).slice(0, 60)}" is not a rule whose interval can be changed`];
  if (!Number.isInteger(days)) return [`care-gap interval ${ruleId}: must be a whole number of days`];
  const { min, max, maxTimesDefault } = BOUNDS.careGapDays;
  const ceiling = Math.min(max, base * maxTimesDefault);
  if (days < min || days > ceiling) {
    return [`care-gap interval ${ruleId}: must be between ${min} and ${ceiling} days (the default is ${base}; it may not be more than ${maxTimesDefault} times the default or ${max} days)`];
  }
  return [];
}

function mergeBands(current, change) {
  if (change === undefined) return { bands: current, errors: [] };
  if (!isPlainObject(change)) return { bands: current, errors: ["bands must be an object keyed by condition"] };
  const errors = [];
  const bands = { ...current };
  for (const [condition, partial] of Object.entries(change)) {
    if (!BAND_CONDITIONS.includes(condition)) {
      errors.push(`bands: "${condition.slice(0, 40)}" has no model band (use ${BAND_CONDITIONS.join(", ")})`);
    } else if (!isPlainObject(partial)) {
      errors.push(`${condition} band must be an object with mediumFrom and highFrom`);
    } else {
      const unknown = Object.keys(partial).filter((k) => k !== "mediumFrom" && k !== "highFrom");
      if (unknown.length) errors.push(`${condition} band: unknown field ${unknown.map((k) => k.slice(0, 30)).join(", ")}`);
      bands[condition] = { ...current[condition], ...Object.fromEntries(Object.entries(partial).filter(([k]) => !unknown.includes(k))) };
    }
  }
  for (const condition of BAND_CONDITIONS) {
    if (bands[condition] !== current[condition]) errors.push(...bandErrors(condition, bands[condition]));
  }
  return { bands, errors };
}

function mergeIntervals(current, change) {
  if (change === undefined) return { careGapIntervals: current, errors: [] };
  if (!isPlainObject(change)) return { careGapIntervals: current, errors: ["careGapIntervals must be an object keyed by rule id"] };
  const errors = [];
  const next = { ...current };
  for (const [ruleId, days] of Object.entries(change)) {
    if (days === null) {
      if (Object.hasOwn(ADJUSTABLE_RULES, ruleId)) delete next[ruleId];
      else errors.push(...intervalErrors(ruleId, 0));
    } else {
      const problems = intervalErrors(ruleId, days);
      errors.push(...problems);
      if (problems.length === 0) next[ruleId] = days;
    }
  }
  return { careGapIntervals: next, errors };
}

function windowErrors(days) {
  const { min, max } = BOUNDS.followUpWindowDays;
  return Number.isInteger(days) && days >= min && days <= max ? [] : [`followUpWindowDays must be a whole number between ${min} and ${max}`];
}

const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const KNOWN_FIELDS = ["reason", "bands", "careGapIntervals", "followUpWindowDays", "expectedVersion"];

/**
 * Applies a partial change to the current settings and checks every bound.
 * @param {object} current settings as returned by defaultSettings() or the service
 * @param {{reason?: string, bands?: object, careGapIntervals?: object, followUpWindowDays?: number}} change
 * @returns {{errors: string[], settings: object|null}} settings is null when there are errors
 */
function applyChange(current, change) {
  const input = isPlainObject(change) ? change : {};
  const errors = [];
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < BOUNDS.reason.min || reason.length > BOUNDS.reason.max) {
    errors.push(`reason is required (${BOUNDS.reason.min} to ${BOUNDS.reason.max} characters)`);
  }

  const bands = mergeBands(current.bands, input.bands);
  const intervals = mergeIntervals(current.careGapIntervals, input.careGapIntervals);
  errors.push(...bands.errors, ...intervals.errors);
  if (input.followUpWindowDays !== undefined) errors.push(...windowErrors(input.followUpWindowDays));

  const unknown = Object.keys(input).filter((k) => !KNOWN_FIELDS.includes(k));
  if (unknown.length) errors.push(`unknown field ${unknown.map((k) => k.slice(0, 30)).join(", ")}`);
  if (errors.length) return { errors, settings: null };

  const settings = {
    ...current,
    bands: bands.bands,
    careGapIntervals: intervals.careGapIntervals,
    followUpWindowDays: input.followUpWindowDays ?? current.followUpWindowDays,
  };
  const changed =
    !sameJson(settings.bands, current.bands) ||
    !sameJson(settings.careGapIntervals, current.careGapIntervals) ||
    settings.followUpWindowDays !== current.followUpWindowDays;
  return changed ? { errors: [], settings } : { errors: ["nothing to change: the values are the same as the current settings"], settings: null };
}

/** The `overrides` argument of evaluateCareGaps for these settings. */
const careGapOverrides = (settings) =>
  Object.fromEntries(Object.entries(settings.careGapIntervals ?? {}).map(([ruleId, days]) => [ruleId, { maxIntervalDays: days }]));

/** Only the fields that define behaviour, for history rows and stored assessments. */
const settingsSnapshot = (settings) => ({
  bands: settings.bands,
  careGapIntervals: settings.careGapIntervals,
  followUpWindowDays: settings.followUpWindowDays,
});

module.exports = {
  BOUNDS,
  BAND_CONDITIONS,
  DEFAULT_BAND,
  DEFAULT_BANDS,
  DEFAULT_MEDIUM_FROM,
  DEFAULT_HIGH_FROM,
  ADJUSTABLE_RULES,
  defaultSettings,
  bandFor,
  applyChange,
  careGapOverrides,
  settingsSnapshot,
};
