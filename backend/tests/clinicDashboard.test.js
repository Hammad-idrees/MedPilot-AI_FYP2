const { buildRow, aggregate, hideSmall, MIN_CELL } = require("../utils/clinicDashboard");

const NOW = new Date("2026-11-24T12:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000);

const emptyFacts = () => ({ labs: { HBA1C: [], LDL: [], CHOL: [], HDL: [] }, bp: [] });
const gapFor = (ruleId, status = "ok") => ({ ruleId, status });
const DIABETES_GAPS = [gapFor("hba1c-monitoring")];

/** A patient row built the way the service builds it. */
function row({ hba1c, bp, ldl, diabetes = false, category = "low", gaps = [], measures = [], assessed = true } = {}) {
  const facts = emptyFacts();
  if (hba1c) facts.labs.HBA1C.push({ date: daysAgo(hba1c.ago), value: hba1c.value });
  if (bp) facts.bp.push({ date: daysAgo(bp.ago), systolic: bp.systolic, diastolic: bp.diastolic });
  if (ldl) facts.labs.LDL.push({ date: daysAgo(ldl.ago), value: ldl.value });
  return buildRow({ facts, latestAssessment: assessed ? { topCategory: category } : null, gaps: [...(diabetes ? DIABETES_GAPS : []), ...gaps], measures, now: NOW });
}
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const find = (list, text) => list.find((r) => r.label.includes(text));

describe("glycaemic control", () => {
  const diabetic = (hba1c) => row({ diabetes: true, hba1c });
  const group = [
    ...many(3, () => diabetic({ ago: 30, value: 6.4 })), // below 7 and below 8
    ...many(2, () => diabetic({ ago: 30, value: 7.5 })), // below 8 only
    ...many(2, () => diabetic({ ago: 30, value: 9.1 })),
    ...many(2, () => diabetic({ ago: 400, value: 6.0 })), // older than 12 months
    ...many(1, () => diabetic(undefined)), // never tested
    ...many(4, () => row({ diabetes: false, hba1c: { ago: 30, value: 5.4 } })), // not in the diabetes group
  ];
  const result = aggregate(group, { suppress: false }).glycaemia;

  test("the denominator is everyone with a diabetes signal, tested or not", () => {
    expect(result.denominator).toBe(10);
    expect(find(result.below, "below 7%")).toMatchObject({ numerator: 3, denominator: 10, rate: 30 });
    expect(find(result.below, "below 8%")).toMatchObject({ numerator: 5, denominator: 10, rate: 50 });
  });

  test("patients without an HbA1c in the last 12 months are counted as no recent HbA1c, never as controlled", () => {
    expect(result.noRecentHbA1c).toMatchObject({ numerator: 3, denominator: 10, rate: 30 });
    // an old result of 6.0 does not make a patient "below 7"
    expect(find(result.below, "below 7%").numerator).toBe(3);
  });

  test("the dates of the results used are reported", () => {
    const rate = find(result.below, "below 7%");
    expect(rate.newestResult).toBe(daysAgo(30).toISOString().slice(0, 10));
    expect(rate.basis).toMatch(/last 12 months/);
  });

  test("an HbA1c exactly 365 days old counts as recent, 366 does not", () => {
    const edge = aggregate([row({ diabetes: true, hba1c: { ago: 365, value: 6 } }), row({ diabetes: true, hba1c: { ago: 366, value: 6 } })], { suppress: false }).glycaemia;
    expect(find(edge.below, "below 7%").numerator).toBe(1);
  });

  test("with nobody in the group the rate is null, not zero", () => {
    const none = aggregate([row({ diabetes: false })], { suppress: false }).glycaemia;
    expect(none.denominator).toBe(0);
    expect(find(none.below, "below 7%").rate).toBeNull();
  });
});

describe("results without a usable number", () => {
  test("an HbA1c with no value is no result: it is never below a target", () => {
    const facts = emptyFacts();
    facts.labs.HBA1C.push({ date: daysAgo(10), value: null });
    const r = buildRow({ facts, latestAssessment: null, gaps: DIABETES_GAPS, measures: [], now: NOW });
    expect(r.hba1c).toBeNull();
    const view = aggregate([r], { suppress: false }).glycaemia;
    expect(find(view.below, "below 7%").numerator).toBe(0);
    expect(view.noRecentHbA1c.numerator).toBe(1);
  });

  test("a blood pressure reading missing its systolic value is no reading", () => {
    const facts = emptyFacts();
    facts.bp.push({ date: daysAgo(10), systolic: null, diastolic: 80 });
    const r = buildRow({ facts, latestAssessment: null, gaps: [], measures: [], now: NOW });
    expect(r.bp).toBeNull();
    expect(aggregate([r], { suppress: false }).bloodPressure.denominator).toBe(0);
  });
});

describe("blood pressure control", () => {
  const rows = [
    ...many(4, () => row({ bp: { ago: 20, systolic: 124, diastolic: 78 } })), // below both
    ...many(3, () => row({ bp: { ago: 20, systolic: 136, diastolic: 84 } })), // below 140/90 only
    ...many(2, () => row({ bp: { ago: 20, systolic: 150, diastolic: 96 } })),
    ...many(1, () => row({ bp: { ago: 20, systolic: 118, diastolic: 92 } })), // diastolic too high
    ...many(2, () => row({ bp: { ago: 500, systolic: 110, diastolic: 70 } })), // too old
    ...many(3, () => row()), // none recorded
  ];
  const result = aggregate(rows, { suppress: false }).bloodPressure;

  test("the denominator is patients with a reading in the last 12 months", () => {
    expect(result.denominator).toBe(10);
    expect(find(result.controlled, "below 140/90")).toMatchObject({ numerator: 7, denominator: 10, rate: 70 });
    expect(find(result.controlled, "below 130/80")).toMatchObject({ numerator: 4, denominator: 10, rate: 40 });
  });

  test("patients with no recent reading are counted separately against all patients", () => {
    expect(result.noRecentReading).toMatchObject({ numerator: 5, denominator: 15 });
  });

  test("both numbers must be under the line, not just the systolic one", () => {
    const one = aggregate([row({ bp: { ago: 5, systolic: 118, diastolic: 92 } })], { suppress: false }).bloodPressure;
    expect(find(one.controlled, "below 140/90").numerator).toBe(0);
  });
});

describe("lipid coverage", () => {
  test("counts an LDL in the last 12 months, among diabetes patients and among everyone", () => {
    const rows = [
      row({ diabetes: true, ldl: { ago: 100, value: 100 } }),
      row({ diabetes: true, ldl: { ago: 500, value: 100 } }),
      row({ diabetes: true }),
      row({ ldl: { ago: 10, value: 90 } }),
    ];
    const lipids = aggregate(rows, { suppress: false }).lipids;
    expect(lipids.diabetes).toMatchObject({ numerator: 1, denominator: 3 });
    expect(lipids.allPatients).toMatchObject({ numerator: 2, denominator: 4 });
  });
});

describe("care gaps, trends and risk categories", () => {
  test("care gaps are counted per rule against the patients the rule applies to", () => {
    const rows = [row({ gaps: [gapFor("uacr-annual", "overdue")] }), row({ gaps: [gapFor("uacr-annual", "due_soon")] }), row({ gaps: [gapFor("uacr-annual", "ok")] }), row({})];
    const rule = aggregate(rows, { suppress: false }).careGaps.find((r) => r.ruleId === "uacr-annual");
    expect(rule.applies).toBe(3);
    expect(rule.overdue).toMatchObject({ numerator: 1, denominator: 3 });
    expect(rule.dueSoon).toMatchObject({ numerator: 1, denominator: 3 });
  });

  test("a trend is only counted among patients with enough results to have one", () => {
    const measure = (key, trend, status = "ok") => ({ key, status, trend });
    const rows = [
      row({ measures: [measure("egfr", "falling")] }),
      row({ measures: [measure("egfr", "no_clear_trend")] }),
      row({ measures: [measure("egfr", null, "insufficient_data")] }),
      row({ measures: [measure("hba1c", "rising")] }),
      row(),
    ];
    const trends = aggregate(rows, { suppress: false }).adverseTrends;
    expect(find(trends, "eGFR falling")).toMatchObject({ numerator: 1, denominator: 2 });
    expect(find(trends, "HbA1c rising")).toMatchObject({ numerator: 1, denominator: 1 });
  });

  test("patients never assessed are their own category, and an unrecognised category is unknown", () => {
    const rows = [row({ category: "high" }), row({ assessed: false }), row({ category: "weird" })];
    const cells = Object.fromEntries(aggregate(rows, { suppress: false }).riskCategories.map((c) => [c.category, c.count]));
    expect(cells).toEqual({ high: 1, medium: 0, low: 0, unknown: 1, never_assessed: 1 });
  });
});

describe("small-group suppression for the clinic-wide view", () => {
  test(`a rate with a numerator under ${MIN_CELL} is hidden entirely`, () => {
    const rows = [...many(3, () => row({ bp: { ago: 5, systolic: 120, diastolic: 70 } })), ...many(10, () => row({ bp: { ago: 5, systolic: 160, diastolic: 100 } }))];
    const hidden = find(aggregate(rows, { suppress: true }).bloodPressure.controlled, "below 140/90");
    expect(hidden).toMatchObject({ suppressed: true, numerator: null, denominator: null, rate: null });
  });

  test("a rate whose rest of the group is under 5 is hidden too, so it cannot be recovered by subtraction", () => {
    const rows = [...many(12, () => row({ bp: { ago: 5, systolic: 120, diastolic: 70 } })), ...many(2, () => row({ bp: { ago: 5, systolic: 160, diastolic: 100 } }))];
    expect(find(aggregate(rows, { suppress: true }).bloodPressure.controlled, "below 140/90").suppressed).toBe(true);
  });

  test("a rate with every group at least 5 is shown", () => {
    const rows = [...many(6, () => row({ bp: { ago: 5, systolic: 120, diastolic: 70 } })), ...many(6, () => row({ bp: { ago: 5, systolic: 160, diastolic: 100 } }))];
    expect(find(aggregate(rows, { suppress: true }).bloodPressure.controlled, "below 140/90")).toMatchObject({ suppressed: false, numerator: 6, denominator: 12 });
  });

  test("the doctor's own view is never suppressed", () => {
    const rows = many(2, () => row({ bp: { ago: 5, systolic: 120, diastolic: 70 } }));
    const view = aggregate(rows, { suppress: false });
    expect(view.patientCount).toBe(2);
    expect(find(view.bloodPressure.controlled, "below 140/90")).toMatchObject({ suppressed: false, numerator: 2 });
  });

  test("a hidden cell in the risk distribution also hides the smallest other cell", () => {
    const rows = [...many(20, () => row({ category: "low" })), ...many(9, () => row({ category: "medium" })), ...many(2, () => row({ category: "high" })), ...many(6, () => row({ assessed: false }))];
    const cells = aggregate(rows, { suppress: true }).riskCategories;
    const byName = Object.fromEntries(cells.map((c) => [c.category, c]));
    expect(byName.high.suppressed).toBe(true);
    // unknown is 0 and high is 2: together 2 patients, a group under 5, so the smallest shown cell (never assessed, 6) is hidden too
    expect(byName.unknown.suppressed).toBe(true);
    expect(byName.never_assessed.suppressed).toBe(true);
    expect(byName.low).toMatchObject({ suppressed: false, count: 20 });
    expect(byName.medium).toMatchObject({ suppressed: false, count: 9 });
  });

  test("when exactly one distribution cell is small, a second one is hidden as well", () => {
    const rows = [...many(20, () => row({ category: "low" })), ...many(9, () => row({ category: "medium" })), ...many(7, () => row({ category: "high" })), ...many(5, () => row({ category: "unknown" })), ...many(3, () => row({ assessed: false }))];
    const cells = aggregate(rows, { suppress: true }).riskCategories;
    expect(cells.filter((c) => c.suppressed).map((c) => c.category).sort()).toEqual(["never_assessed", "unknown"]);
  });

  test("hidden cells whose sum is under 5 pull in further cells until the hidden total is at least 5", () => {
    const rows = [...many(30, () => row({ category: "low" })), ...many(2, () => row({ category: "high" })), ...many(1, () => row({ category: "medium" })), ...many(8, () => row({ assessed: false }))];
    const cells = aggregate(rows, { suppress: true }).riskCategories;
    const hidden = cells.filter((c) => c.suppressed).map((c) => c.category);
    // high 2 + medium 1 + unknown 0 = 3 is under 5, so never assessed (8) joins them
    expect(hidden.sort()).toEqual(["high", "medium", "never_assessed", "unknown"]);
    const shownTotal = cells.filter((c) => !c.suppressed).reduce((s, c) => s + c.count, 0);
    expect(rows.length - shownTotal).toBeGreaterThanOrEqual(5);
  });

  test("the group sizes printed beside the rates are hidden when the rest of the clinic is a small group", () => {
    const rows = [...many(12, () => row({ diabetes: true, bp: { ago: 5, systolic: 120, diastolic: 70 } })), ...many(2, () => row())];
    const view = aggregate(rows, { suppress: true });
    // 12 of 14 patients have a diabetes signal: the 2 without would be recovered from 14 - 12
    expect(view.glycaemia.denominator).toBeNull();
    expect(view.bloodPressure.denominator).toBeNull();
    expect(aggregate(rows, { suppress: false }).glycaemia.denominator).toBe(12);
  });

  test("the group sizes are shown when both sides are at least 5", () => {
    const rows = [...many(8, () => row({ diabetes: true })), ...many(7, () => row({ bp: { ago: 5, systolic: 120, diastolic: 70 } }))];
    const view = aggregate(rows, { suppress: true });
    expect(view.glycaemia.denominator).toBe(8);
    expect(view.bloodPressure.denominator).toBe(7);
  });

  test("the patient total is hidden when it is under 5 and plain counts follow the same rule", () => {
    expect(aggregate(many(3, () => row()), { suppress: true }).patientCount).toBeNull();
    expect(hideSmall(4, true)).toEqual({ value: null, suppressed: true });
    expect(hideSmall(5, true)).toEqual({ value: 5, suppressed: false });
    expect(hideSmall(1, false)).toEqual({ value: 1, suppressed: false });
  });

  test("no patient-level field is present in any aggregate", () => {
    const text = JSON.stringify(aggregate(many(8, () => row({ diabetes: true, hba1c: { ago: 5, value: 7 }, bp: { ago: 5, systolic: 130, diastolic: 80 } })), { suppress: true }));
    expect(text).not.toMatch(/patientId|fullName|"id"|dateOfBirth/);
  });
});
