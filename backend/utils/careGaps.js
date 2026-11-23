// Care gaps: checks a patient should have had by now, from the rules table in data/careGapRules.js.
// Pure functions over a patient's structured facts and an injected clock. A rule that applies to a patient and
// has no matching result in the record is "overdue" with lastDone null, never "ok".

const { CARE_GAP_RULES, SEARCHED_YEARS } = require("../data/careGapRules");
const { classifyBloodPressure } = require("./guidelines");
const { localToday, calendarDay } = require("./localDay");
const { buildTrajectories } = require("./trajectoryMeasures");

const DAY_MS = 24 * 60 * 60 * 1000;
const DIABETES_HBA1C = 6.5;
const STATUS_ORDER = { overdue: 0, due_soon: 1, unknown: 2, ok: 3 };

const dayOf = (date) => calendarDay(date).toISOString().slice(0, 10);
const newest = (items) => items.reduce((best, item) => (!best || new Date(item.date) > new Date(best.date) ? item : best), null);
const addDays = (date, days) => new Date(calendarDay(date).getTime() + days * DAY_MS);

/** Dates on which the measure was done, as { date, value? } entries, oldest first. */
function measureEvents(measure, facts) {
  if (measure.kind === "bp") return facts.bp.map((r) => ({ date: r.date, value: r.systolic }));
  if (measure.kind === "lab") return measure.codes.flatMap((code) => facts.labs[code] ?? []);
  if (measure.kind === "lipidPanel") {
    const days = (code) => new Set((facts.labs[code] ?? []).map((r) => dayOf(r.date)));
    const hdlDays = days("HDL");
    const cholDays = days("CHOL");
    const fromLdl = facts.labs.LDL ?? [];
    const fromCholHdl = (facts.labs.CHOL ?? []).filter((r) => hdlDays.has(dayOf(r.date)) && cholDays.has(dayOf(r.date)));
    return [...fromLdl, ...fromCholHdl];
  }
  return [];
}

/** Named conditions a rule can apply under. Each returns { applies, why } so the reason is always shown. */
function buildSignals(facts, trajectories) {
  const hba1c = newest(facts.labs.HBA1C ?? []);
  const reasons = [];
  if (facts.profile?.hasDiabetes === true) reasons.push("known diabetes is recorded in the risk profile");
  if (hba1c && hba1c.value >= DIABETES_HBA1C) reasons.push(`the latest HbA1c, ${hba1c.value}% on ${dayOf(hba1c.date)}, is ${DIABETES_HBA1C}% or more`);
  const diabetes = { applies: reasons.length > 0, why: `Applies because ${reasons.join(" and ")}.` };

  const egfr = trajectories.measures.find((m) => m.key === "egfr");
  const falling = egfr?.status === "ok" && egfr.trend === "falling";
  return {
    diabetes,
    hasBpReadings: { applies: facts.bp.length > 0, why: "Applies because blood pressure readings are recorded." },
    egfrFallingWithoutDiabetes: {
      applies: falling && !diabetes.applies,
      why: "Applies because the eGFR trend is falling and no diabetes signal is recorded.",
    },
  };
}

const gapBase = (rule, signal) => ({
  ruleId: rule.id,
  code: rule.code,
  label: rule.label,
  weight: rule.weight,
  source: rule.source,
  note: rule.note ?? null,
  appliesBecause: signal.why,
});

function intervalFor(rule, last, overrides) {
  const configured = overrides[rule.id]?.maxIntervalDays ?? rule.maxIntervalDays;
  if (rule.tighten && last && last.value > rule.tighten.whenLastAbove) {
    return { days: Math.min(configured, rule.tighten.maxIntervalDays), tightened: true };
  }
  return { days: configured, tightened: false };
}

function evaluateInterval(rule, signal, facts, today, overrides) {
  const last = newest(measureEvents(rule.measure, facts));
  const base = gapBase(rule, signal);
  if (!last) {
    return {
      ...base,
      status: "overdue",
      lastDone: null,
      dueBy: null,
      daysOverdue: null,
      why: `No ${rule.label} result in the last ${SEARCHED_YEARS} years of the record. ${signal.why}`,
    };
  }
  const { days, tightened } = intervalFor(rule, last, overrides);
  const dueBy = addDays(last.date, days);
  const daysLeft = Math.round((dueBy - today) / DAY_MS);
  const status = daysLeft < 0 ? "overdue" : daysLeft <= rule.dueSoonDays ? "due_soon" : "ok";
  const interval = tightened ? `every ${days} days because the last value, ${last.value}, is above ${rule.tighten.whenLastAbove}` : `at least every ${days} days`;
  const timing = daysLeft < 0 ? `${-daysLeft} day${daysLeft === -1 ? "" : "s"} overdue` : daysLeft === 0 ? "due today" : `due in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`;
  return {
    ...base,
    status,
    lastDone: calendarDay(last.date).toISOString(),
    dueBy: dueBy.toISOString(),
    daysOverdue: daysLeft < 0 ? -daysLeft : null,
    why: `Last done ${dayOf(last.date)}; needed ${interval}; ${timing}. ${signal.why}`,
  };
}

const uncontrolled = (reading) => classifyBloodPressure({ systolic: reading.systolic, diastolic: reading.diastolic })?.category === "high";
const readingText = (r) => `${dayOf(r.date)}: ${r.systolic}/${r.diastolic}`;

function evaluateBpControl(rule, signal, facts) {
  const base = { ...gapBase(rule, signal), dueBy: null, daysOverdue: null };
  const recent = facts.bp.filter((r) => r.diastolic != null).slice(-2);
  const lastDone = recent.length ? calendarDay(recent[recent.length - 1].date).toISOString() : null;
  if (recent.length < 2) {
    return { ...base, status: "unknown", lastDone, why: "Only one reading with both numbers is recorded, so control cannot be judged. Record another." };
  }
  const flags = recent.map(uncontrolled);
  const text = `Last two readings (${recent.map(readingText).join("; ")} mmHg).`;
  if (flags.every(Boolean)) return { ...base, status: "overdue", lastDone, why: `${text} Both are at or above 140/90, so blood pressure is not controlled.` };
  if (flags[1]) return { ...base, status: "due_soon", lastDone, why: `${text} The latest is at or above 140/90 but the one before was not; repeat it to confirm.` };
  return { ...base, status: "ok", lastDone, why: `${text} The latest is below 140/90.` };
}

const EVALUATORS = {
  interval: evaluateInterval,
  bpControl: (rule, signal, facts) => evaluateBpControl(rule, signal, facts),
};

const bySeverity = (a, b) =>
  STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
  (b.daysOverdue ?? Infinity) - (a.daysOverdue ?? Infinity) ||
  a.code - b.code;

/**
 * @param {{patient: object, profile: object|null, labs: Object<string, Array>, bp: Array, weight: Array}} facts
 * @param {{now?: Date, overrides?: Object<string, {maxIntervalDays: number}>, trajectories?: object, rules?: Array}} [options]
 * @returns {{asOf: string, gaps: Array}} one entry per rule that applies to the patient, most urgent first
 */
function evaluateCareGaps(facts, { now = new Date(), overrides = {}, trajectories, rules = CARE_GAP_RULES } = {}) {
  const today = localToday(now);
  const signals = buildSignals(facts, trajectories ?? buildTrajectories(facts, now));
  const gaps = rules
    .filter((rule) => signals[rule.appliesWhen]?.applies)
    .map((rule) => EVALUATORS[rule.evaluator](rule, signals[rule.appliesWhen], facts, today, overrides))
    .sort(bySeverity);
  return { asOf: today.toISOString(), gaps };
}

module.exports = { evaluateCareGaps, buildSignals, measureEvents };
