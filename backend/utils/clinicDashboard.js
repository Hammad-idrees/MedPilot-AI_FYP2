// Clinic overview: aggregates over many patients' structured results. Pure functions over per-patient rows and an injected clock.
//
// Every rate carries its numerator, its denominator, what it was measured on and the dates of the results used. A patient with
// no result in the window is never counted as "controlled". HbA1c control uses every patient with a diabetes signal as the
// denominator, so a patient without a result is in it and in "no recent result". Blood pressure control uses the patients with a
// recent reading (and says so); the ones without are counted separately against all patients.
// For the administrator's clinic-wide view small groups are suppressed so nobody can be picked out of the numbers (see suppressRate).

const { measureEvents } = require("./careGaps");
const { CARE_GAP_RULES } = require("../data/careGapRules");

const DAY_MS = 24 * 60 * 60 * 1000;
const RECENT_DAYS = 365;
const MIN_CELL = 5;
const HBA1C_TARGETS = [7, 8];
const BP_TARGETS = [
  { label: "below 140/90", systolic: 140, diastolic: 90 },
  { label: "below 130/80", systolic: 130, diastolic: 80 },
];
const CATEGORIES = ["high", "medium", "low", "unknown", "never_assessed"];
const LIPID_MEASURE = { kind: "lipidPanel" };

const newest = (list) => list.reduce((best, item) => (!best || new Date(item.date) > new Date(best.date) ? item : best), null);
const recent = (item, now) => (item && (now - new Date(item.date)) / DAY_MS <= RECENT_DAYS ? item : null);
const day = (date) => new Date(date).toISOString().slice(0, 10);

/** What the dashboard needs to know about one patient. */
function buildRow({ facts, latestAssessment, gaps, measures, now }) {
  // a result without a usable number is the same as no result: it must never compare as "below" a target
  const hba1c = recent(newest((facts.labs.HBA1C ?? []).filter((r) => Number.isFinite(r.value))), now);
  const bpReading = recent(newest(facts.bp.filter((r) => Number.isFinite(r.systolic) && Number.isFinite(r.diastolic))), now);
  const lipid = recent(newest(measureEvents(LIPID_MEASURE, facts)), now);
  const trendOf = (key) => {
    const m = measures.find((x) => x.key === key);
    return m?.status === "ok" ? m.trend : null;
  };
  return {
    category: latestAssessment ? (CATEGORIES.includes(latestAssessment.topCategory) ? latestAssessment.topCategory : "unknown") : "never_assessed",
    diabetes: gaps.some((g) => g.ruleId === "hba1c-monitoring"),
    hba1c,
    bp: bpReading,
    lipid,
    gaps: gaps.map((g) => ({ ruleId: g.ruleId, status: g.status })),
    trends: { egfr: trendOf("egfr"), hba1c: trendOf("hba1c"), systolicBp: trendOf("systolicBp") },
  };
}

const spread = (dates) => (dates.length ? { newestResult: day(dates.reduce((a, b) => (new Date(a) > new Date(b) ? a : b))), oldestResult: day(dates.reduce((a, b) => (new Date(a) < new Date(b) ? a : b))) } : { newestResult: null, oldestResult: null });

// A rate is hidden when its numerator, its denominator or the rest of its group (denominator minus numerator) is under MIN_CELL:
// any of them would let a reader work out a small group, alone or by subtraction.
const isSmall = (n, d) => n < MIN_CELL || d < MIN_CELL || d - n < MIN_CELL;

function rate({ label, basis, numerator, denominator, dates = [], suppress }) {
  const base = { label, basis };
  if (suppress && isSmall(numerator, denominator)) {
    return { ...base, suppressed: true, numerator: null, denominator: null, rate: null, newestResult: null, oldestResult: null, note: `Hidden: a group of fewer than ${MIN_CELL} patients.` };
  }
  return {
    ...base,
    suppressed: false,
    numerator,
    denominator,
    rate: denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : null,
    ...spread(dates),
  };
}

// A group size printed next to rates must follow the same rule as the rates: otherwise (all patients minus this size) gives the hidden remainder.
const shownTotal = (n, all, suppress) => (suppress && isSmall(n, all) ? null : n);

const count = (rows, test) => rows.filter(test).length;
const datesOf = (rows, pick) => rows.map(pick).filter(Boolean).map((item) => item.date);

function glycaemia(rows, suppress) {
  const group = rows.filter((r) => r.diabetes);
  const tested = group.filter((r) => r.hba1c);
  const basis = "latest HbA1c in the last 12 months, among patients with a diabetes signal (known diabetes in the risk profile, or an HbA1c of 6.5% or more)";
  return {
    denominator: shownTotal(group.length, rows.length, suppress),
    below: HBA1C_TARGETS.map((target) =>
      rate({ label: `HbA1c below ${target}%`, basis, numerator: count(group, (r) => r.hba1c && r.hba1c.value < target), denominator: group.length, dates: datesOf(tested, (r) => r.hba1c), suppress }),
    ),
    noRecentHbA1c: rate({ label: "No HbA1c in the last 12 months", basis, numerator: group.length - tested.length, denominator: group.length, dates: datesOf(tested, (r) => r.hba1c), suppress }),
  };
}

function bloodPressure(rows, suppress) {
  const withReading = rows.filter((r) => r.bp);
  const basis = "latest blood pressure reading in the last 12 months (one clinic reading, not a confirmed average), among patients with such a reading";
  return {
    denominator: shownTotal(withReading.length, rows.length, suppress),
    controlled: BP_TARGETS.map((t) =>
      rate({
        label: `Blood pressure ${t.label}`,
        basis,
        numerator: count(withReading, (r) => r.bp.systolic < t.systolic && r.bp.diastolic < t.diastolic),
        denominator: withReading.length,
        dates: datesOf(withReading, (r) => r.bp),
        suppress,
      }),
    ),
    noRecentReading: rate({ label: "No blood pressure reading in the last 12 months", basis: "all patients in scope", numerator: rows.length - withReading.length, denominator: rows.length, dates: datesOf(withReading, (r) => r.bp), suppress }),
  };
}

function lipids(rows, suppress) {
  const diabetic = rows.filter((r) => r.diabetes);
  const basis = "an LDL result, or total cholesterol with HDL on one day, in the last 12 months";
  return {
    diabetes: rate({ label: "Lipid profile in the last 12 months (diabetes signal)", basis, numerator: count(diabetic, (r) => r.lipid), denominator: diabetic.length, dates: datesOf(diabetic, (r) => r.lipid), suppress }),
    allPatients: rate({ label: "Lipid profile in the last 12 months (all patients)", basis, numerator: count(rows, (r) => r.lipid), denominator: rows.length, dates: datesOf(rows, (r) => r.lipid), suppress }),
  };
}

function careGapsByRule(rows, suppress) {
  return CARE_GAP_RULES.map((rule) => {
    const applies = rows.map((r) => r.gaps.find((g) => g.ruleId === rule.id)).filter(Boolean);
    return {
      ruleId: rule.id,
      label: rule.label,
      applies: suppress && applies.length < MIN_CELL ? null : applies.length,
      overdue: rate({ label: `${rule.label}: overdue`, basis: "patients the rule applies to", numerator: count(applies, (g) => g.status === "overdue"), denominator: applies.length, suppress }),
      dueSoon: rate({ label: `${rule.label}: due soon`, basis: "patients the rule applies to", numerator: count(applies, (g) => g.status === "due_soon"), denominator: applies.length, suppress }),
    };
  });
}

function adverseTrends(rows, suppress) {
  const spec = [
    { key: "egfr", label: "eGFR falling", adverse: "falling" },
    { key: "hba1c", label: "HbA1c rising", adverse: "rising" },
    { key: "systolicBp", label: "Systolic blood pressure rising", adverse: "rising" },
  ];
  return spec.map(({ key, label, adverse }) => {
    const evaluable = rows.filter((r) => r.trends[key] != null);
    return rate({
      label,
      basis: "patients with enough results for a trend (at least 3 results over 6 months or more)",
      numerator: count(evaluable, (r) => r.trends[key] === adverse),
      denominator: evaluable.length,
      suppress,
    });
  });
}

/** Counts in a partition. A hidden cell also hides the smallest other cell, so it cannot be recovered by subtracting from the total. */
function distribution(rows, suppress) {
  const cells = CATEGORIES.map((category) => ({ category, count: count(rows, (r) => r.category === category) }));
  if (!suppress) return cells.map((c) => ({ ...c, suppressed: false }));
  const hidden = new Set(cells.filter((c) => c.count < MIN_CELL).map((c) => c.category));
  const hiddenTotal = () => cells.filter((c) => hidden.has(c.category)).reduce((sum, c) => sum + c.count, 0);
  // With the patient total shown, the hidden cells add up to (total minus the shown cells). That sum must itself be a group of at least
  // MIN_CELL, and one hidden cell alone is just the total minus the others, so keep hiding the smallest shown cell until both hold.
  while (hidden.size > 0 && (hidden.size === 1 || hiddenTotal() < MIN_CELL)) {
    const next = cells.filter((c) => !hidden.has(c.category)).sort((a, b) => a.count - b.count)[0];
    if (!next) break;
    hidden.add(next.category);
  }
  return cells.map((c) => (hidden.has(c.category) ? { category: c.category, count: null, suppressed: true } : { ...c, suppressed: false }));
}

/** @param {Array} rows from buildRow  @param {{suppress: boolean}} options */
function aggregate(rows, { suppress }) {
  return {
    patientCount: suppress && rows.length < MIN_CELL ? null : rows.length,
    riskCategories: distribution(rows, suppress),
    glycaemia: glycaemia(rows, suppress),
    bloodPressure: bloodPressure(rows, suppress),
    lipids: lipids(rows, suppress),
    careGaps: careGapsByRule(rows, suppress),
    adverseTrends: adverseTrends(rows, suppress),
  };
}

const hideSmall = (n, suppress) => (suppress && n < MIN_CELL ? { value: null, suppressed: true } : { value: n, suppressed: false });

module.exports = { buildRow, aggregate, hideSmall, MIN_CELL, RECENT_DAYS };
