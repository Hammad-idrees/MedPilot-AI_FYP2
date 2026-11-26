const { buildRow, aggregate, MIN_CELL } = require("../utils/clinicDashboard");
const { CARE_GAP_RULES } = require("../data/careGapRules");

// Complement suppression for the administrator's clinic-wide view: no shown number may let a reader work out a group of 1 to 4
// patients by subtracting it from another shown number.

const NOW = new Date("2026-11-24T12:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000);
const many = (n, make) => Array.from({ length: n }, (_, i) => make(i));
const inRange = (n) => n >= 1 && n < MIN_CELL;
const GAP_STATUS = ["ok", "overdue", "due_soon"];
const DIABETES_RULES = CARE_GAP_RULES.filter((r) => r.appliesWhen === "diabetes").map((r) => r.id);

const READING = {
  controlled: { systolic: 120, diastolic: 70 },
  between: { systolic: 135, diastolic: 85 },
  high: { systolic: 160, diastolic: 100 },
};

/** A patient shaped the way the service builds it: diabetes rules apply to the diabetes group, the blood pressure rule to anyone with a reading. */
function patient({ diabetes = false, hba1c, bp, bpOld = false, lipid = false, status = "ok", egfrFalling = false, trend = {} } = {}) {
  const facts = { labs: { HBA1C: [], LDL: [], CHOL: [], HDL: [] }, bp: [] };
  if (hba1c) facts.labs.HBA1C.push({ date: daysAgo(hba1c.ago), value: hba1c.value });
  if (bp) facts.bp.push({ date: daysAgo(5), ...bp });
  if (bpOld) facts.bp.push({ date: daysAgo(500), ...READING.controlled });
  if (lipid) facts.labs.LDL.push({ date: daysAgo(20), value: 100 });
  const gaps = [];
  if (diabetes) DIABETES_RULES.forEach((id) => gaps.push({ ruleId: id, status }));
  if (bp || bpOld) gaps.push({ ruleId: "bp-uncontrolled", status });
  if (egfrFalling && !diabetes) gaps.push({ ruleId: "egfr-declining-recheck", status });
  const measures = Object.entries(trend).map(([key, t]) => ({ key, status: "ok", trend: t }));
  return buildRow({ facts, latestAssessment: { topCategory: "low" }, gaps, measures, now: NOW });
}

/** Every group size a reader can work out from the shown numbers, by subtraction. */
function derivableCells(view) {
  const total = view.patientCount;
  if (total == null) return [];
  const cells = [];
  const shown = (r) => (r && !r.suppressed ? r : null);

  const gly = view.glycaemia;
  const [below7, below8] = gly.below.map(shown);
  const none = shown(gly.noRecentHbA1c);
  const diabetesSize = gly.denominator ?? below7?.denominator ?? below8?.denominator ?? none?.denominator ?? null;
  if (diabetesSize != null) {
    cells.push(total - diabetesSize);
    const top = below8 ?? below7;
    cells.push(diabetesSize - (none?.numerator ?? 0) - (top?.numerator ?? 0));
    if (below7 && below8) cells.push(below8.numerator - below7.numerator);
  }

  const bp = view.bloodPressure;
  const [c140, c130] = bp.controlled.map(shown);
  const readSize = bp.denominator ?? c140?.denominator ?? c130?.denominator ?? null;
  if (readSize != null) {
    cells.push(total - readSize);
    if (c140) cells.push(readSize - c140.numerator);
    if (c140 && c130) cells.push(c140.numerator - c130.numerator);
  }
  if (shown(bp.noRecentReading)) cells.push(bp.noRecentReading.numerator, total - bp.noRecentReading.numerator);

  for (const gap of view.careGaps) {
    if (gap.applies == null) continue;
    cells.push(total - gap.applies);
    cells.push(gap.applies - (shown(gap.overdue)?.numerator ?? 0) - (shown(gap.dueSoon)?.numerator ?? 0));
    if (gap.ruleId === "egfr-declining-recheck" && diabetesSize != null) cells.push(total - diabetesSize - gap.applies);
    if (gap.ruleId === "bp-uncontrolled" && readSize != null) cells.push(gap.applies - readSize);
  }

  for (const t of view.adverseTrends.map(shown).filter(Boolean)) cells.push(total - t.denominator, t.denominator - t.numerator);

  const lipidDiabetes = shown(view.lipids.diabetes);
  const lipidAll = shown(view.lipids.allPatients);
  if (lipidDiabetes) cells.push(total - lipidDiabetes.denominator, lipidDiabetes.denominator - lipidDiabetes.numerator);
  if (lipidAll) cells.push(total - lipidAll.numerator);
  if (lipidDiabetes && lipidAll) {
    cells.push(lipidAll.numerator - lipidDiabetes.numerator, total - lipidDiabetes.denominator - lipidAll.numerator + lipidDiabetes.numerator);
  }
  return cells.filter(Number.isFinite);
}

const smallCells = (view) => derivableCells(view).filter(inRange);

describe("clinic-wide view: the rest of a group is never a small group", () => {
  test("reported case: 27 patients, 26 with a blood pressure reading, one without", () => {
    const rows = [
      ...many(18, () => patient({ bp: READING.controlled })),
      ...many(8, () => patient({ bp: READING.high })),
      patient(), // the one patient without a reading
    ];
    const view = aggregate(rows, { suppress: true });
    expect(view.patientCount).toBe(27);
    // 26 shown beside 27 would name the one patient without a reading
    expect(view.bloodPressure.denominator).toBeNull();
    view.bloodPressure.controlled.forEach((r) => expect(r).toMatchObject({ suppressed: true, numerator: null, denominator: null }));
    expect(view.bloodPressure.noRecentReading.suppressed).toBe(true);
    // the blood pressure care-gap rule applies to the same 26
    const rule = view.careGaps.find((g) => g.ruleId === "bp-uncontrolled");
    expect(rule.applies).toBeNull();
    expect(rule.overdue.suppressed).toBe(true);
    expect(smallCells(view)).toEqual([]);
    expect(JSON.stringify(view)).not.toMatch(/\b26\b/);
  });

  test("the doctor's view still shows those numbers", () => {
    const rows = [...many(26, () => patient({ diabetes: true, bp: READING.controlled })), patient()];
    const view = aggregate(rows, { suppress: false });
    expect(view.glycaemia.denominator).toBe(26);
    expect(view.bloodPressure.denominator).toBe(26);
    expect(view.careGaps.find((g) => g.ruleId === "hba1c-monitoring").applies).toBe(26);
    expect(view.careGaps.find((g) => g.ruleId === "bp-uncontrolled").applies).toBe(26);
  });

  test("a diabetes group of 26 in a clinic of 27 is hidden everywhere it is printed", () => {
    const rows = [...many(26, () => patient({ diabetes: true, hba1c: { ago: 10, value: 6.5 }, lipid: true })), patient()];
    const view = aggregate(rows, { suppress: true });
    expect(view.glycaemia.denominator).toBeNull();
    [...view.glycaemia.below, view.glycaemia.noRecentHbA1c, view.lipids.diabetes].forEach((r) => expect(r.suppressed).toBe(true));
    DIABETES_RULES.forEach((id) => expect(view.careGaps.find((g) => g.ruleId === id).applies).toBeNull());
    expect(smallCells(view)).toEqual([]);
  });

  test("a group the same size as the clinic hides nobody and stays visible", () => {
    const rows = [...many(6, () => patient({ bp: READING.controlled })), ...many(6, () => patient({ bp: READING.high }))];
    const view = aggregate(rows, { suppress: true });
    expect(view.bloodPressure.denominator).toBe(12);
    expect(view.bloodPressure.controlled[0]).toMatchObject({ suppressed: false, numerator: 6, denominator: 12 });
  });

  test("the falling-eGFR rule is for patients without diabetes: clinic minus both groups is not a small group", () => {
    // 30 patients: 22 with diabetes, 6 without diabetes and a falling eGFR, 2 with neither
    const rows = [...many(22, () => patient({ diabetes: true })), ...many(6, () => patient({ egfrFalling: true })), ...many(2, () => patient())];
    const view = aggregate(rows, { suppress: true });
    expect(view.glycaemia.denominator).toBe(22);
    expect(view.careGaps.find((g) => g.ruleId === "egfr-declining-recheck").applies).toBeNull();
    expect(smallCells(view)).toEqual([]);
  });

  test("the blood pressure rule covers anyone with a reading: its group minus the 12-month group is not small", () => {
    // 30 patients: 20 with a reading this year, 3 with only an older reading, 7 with none
    const rows = [...many(20, () => patient({ bp: READING.controlled })), ...many(3, () => patient({ bpOld: true })), ...many(7, () => patient())];
    const view = aggregate(rows, { suppress: true });
    expect(view.bloodPressure.denominator).toBe(20);
    expect(view.careGaps.find((g) => g.ruleId === "bp-uncontrolled").applies).toBeNull();
    expect(smallCells(view)).toEqual([]);
  });

  test("the 130/80 group inside the 140/90 group does not give the patients between the lines", () => {
    // 13 below 130/80, 3 between the lines, 9 at or above 140/90, 5 with no reading
    const rows = [
      ...many(13, () => patient({ bp: READING.controlled })),
      ...many(3, () => patient({ bp: READING.between })),
      ...many(9, () => patient({ bp: READING.high })),
      ...many(5, () => patient()),
    ];
    const view = aggregate(rows, { suppress: true });
    expect(view.bloodPressure.controlled.filter((r) => !r.suppressed).length).toBeLessThan(2);
    expect(smallCells(view)).toEqual([]);
  });

  test("HbA1c below 7 inside below 8, and the tested patients at 8 or more, are not small groups", () => {
    // 28 with diabetes: 12 below 7, 3 from 7 to under 8, 9 at 8 or more, 4 with no result; 6 without diabetes
    const make = (value) => patient({ diabetes: true, hba1c: value == null ? undefined : { ago: 20, value } });
    const rows = [...many(12, () => make(6.2)), ...many(3, () => make(7.4)), ...many(9, () => make(9)), ...many(4, () => make(null)), ...many(6, () => patient())];
    const view = aggregate(rows, { suppress: true });
    expect(smallCells(view)).toEqual([]);
  });

  test("overdue, due soon and the rest of a rule's group are not small groups", () => {
    // 20 with diabetes: 7 overdue, 11 due soon, 2 fine; 10 without
    const rows = [
      ...many(7, () => patient({ diabetes: true, status: "overdue" })),
      ...many(11, () => patient({ diabetes: true, status: "due_soon" })),
      ...many(2, () => patient({ diabetes: true })),
      ...many(10, () => patient()),
    ];
    const view = aggregate(rows, { suppress: true });
    const rule = view.careGaps.find((g) => g.ruleId === "hba1c-monitoring");
    expect(rule.applies).toBe(20);
    expect([rule.overdue, rule.dueSoon].filter((r) => !r.suppressed)).toHaveLength(1);
    expect(smallCells(view)).toEqual([]);
  });

  test("a trend denominator leaves no small rest of the clinic", () => {
    const rows = [...many(11, () => patient({ trend: { egfr: "falling" } })), ...many(10, () => patient({ trend: { egfr: "stable" } })), ...many(2, () => patient())];
    const view = aggregate(rows, { suppress: true });
    expect(view.adverseTrends.find((t) => t.label.startsWith("eGFR")).suppressed).toBe(true);
    expect(smallCells(view)).toEqual([]);
  });

  test("random clinics: nothing the administrator sees gives a group of 1 to 4 by subtraction", () => {
    let seed = 20261126;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    const pick = (list) => list[Math.floor(random() * list.length)];
    for (let trial = 0; trial < 500; trial += 1) {
      const size = 5 + Math.floor(random() * 45);
      const diabetesShare = pick([0.1, 0.5, 0.9]);
      const rows = many(size, () => {
        const diabetes = random() < diabetesShare;
        const kind = random();
        return patient({
          diabetes,
          hba1c: diabetes && random() < 0.8 ? { ago: 20, value: pick([6.2, 7.4, 9]) } : undefined,
          bp: kind < 0.7 ? pick(Object.values(READING)) : undefined,
          bpOld: kind >= 0.7 && kind < 0.85,
          lipid: random() < 0.6,
          status: pick(GAP_STATUS),
          egfrFalling: random() < 0.2,
          trend: { egfr: pick(["falling", "stable"]), hba1c: pick(["rising", "stable"]) },
        });
      });
      const small = smallCells(aggregate(rows, { suppress: true }));
      if (small.length > 0) throw new Error(`trial ${trial} (${size} patients) lets a reader derive a group of ${small.join(", ")}`);
    }
  });
});
