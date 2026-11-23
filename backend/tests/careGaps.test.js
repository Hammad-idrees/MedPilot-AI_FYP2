const { evaluateCareGaps, measureEvents } = require("../utils/careGaps");
const { CARE_GAP_RULES } = require("../data/careGapRules");

// "Today" is fixed, never the real clock: 2026-06-15.
const NOW = new Date("2026-06-15T12:00:00Z");

const lab = (date, value) => ({ date: new Date(`${date}T00:00:00Z`), value });
const bp = (date, systolic, diastolic) => ({ date: new Date(`${date}T09:00:00Z`), systolic, diastolic });

const facts = ({ hasDiabetes = null, labs = {}, bps = [] } = {}) => ({
  patient: { id: 1, dateOfBirth: new Date("1960-01-01T00:00:00Z"), gender: "MALE" },
  profile: hasDiabetes === null ? null : { hasDiabetes },
  labs,
  bp: bps,
  weight: [],
});

const diabetic = (labs = {}, bps = []) => facts({ hasDiabetes: true, labs, bps });
const gapsOf = (f, options) => evaluateCareGaps(f, { now: NOW, ...options }).gaps;
const gap = (gaps, id) => gaps.find((g) => g.ruleId === id);

describe("which rules apply", () => {
  test("nothing applies to a patient with no diabetes signal and no data", () => {
    expect(gapsOf(facts())).toEqual([]);
    expect(gapsOf(facts({ hasDiabetes: false, labs: { HBA1C: [lab("2026-01-01", 5.4)] } }))).toEqual([]);
  });

  test("known diabetes in the risk profile triggers the diabetes rules and says why", () => {
    const g = gap(gapsOf(diabetic()), "hba1c-monitoring");
    expect(g.appliesBecause).toMatch(/known diabetes is recorded in the risk profile/);
  });

  test("an HbA1c of 6.5 or more triggers them without a profile", () => {
    const gaps = gapsOf(facts({ labs: { HBA1C: [lab("2026-05-01", 6.5)] } }));
    expect(gap(gaps, "hba1c-monitoring").appliesBecause).toMatch(/HbA1c, 6.5% on 2026-05-01/);
    expect(gap(gaps, "uacr-annual")).toBeDefined();
  });

  test("an HbA1c of 6.4 does not", () => {
    expect(gapsOf(facts({ labs: { HBA1C: [lab("2026-05-01", 6.4)] } }))).toEqual([]);
  });

  test("every rule in the table has a source, a unique id and a unique code", () => {
    const ids = CARE_GAP_RULES.map((r) => r.id);
    const codes = CARE_GAP_RULES.map((r) => r.code);
    expect(new Set(ids).size).toBe(ids.length);
    expect(new Set(codes).size).toBe(codes.length);
    CARE_GAP_RULES.forEach((r) => expect(r.source.length).toBeGreaterThan(20));
  });
});

describe("never measured", () => {
  test("a rule that applies with no data is overdue with no lastDone, never ok", () => {
    const gaps = gapsOf(diabetic());
    for (const id of ["hba1c-monitoring", "uacr-annual", "egfr-annual", "lipids-annual", "bp-measured"]) {
      expect(gap(gaps, id)).toMatchObject({ status: "overdue", lastDone: null, dueBy: null, daysOverdue: null });
      expect(gap(gaps, id).why).toMatch(/^No .* result in the last 5 years/);
    }
    expect(gap(gaps, "bp-uncontrolled")).toBeUndefined();
  });
});

describe("interval boundaries (today is 2026-06-15)", () => {
  const hba1c = (date, value = 6.8) => gap(gapsOf(diabetic({ HBA1C: [lab(date, value)] })), "hba1c-monitoring");

  test("an HbA1c done 183 days ago falls due today, not overdue", () => {
    const g = hba1c("2025-12-14");
    expect(g.status).toBe("due_soon");
    expect(g.dueBy.slice(0, 10)).toBe("2026-06-15");
    expect(g.daysOverdue).toBeNull();
    expect(g.why).toMatch(/due today/);
  });

  test("one day earlier it is one day overdue", () => {
    const g = hba1c("2025-12-13");
    expect(g.status).toBe("overdue");
    expect(g.daysOverdue).toBe(1);
    expect(g.lastDone.slice(0, 10)).toBe("2025-12-13");
    expect(g.why).toMatch(/1 day overdue/);
  });

  test("due soon starts 30 days before the due date and not 31", () => {
    // 183-day interval: last done 2026-01-14 is due 2026-07-16 (31 days away); 2026-01-13 is due 2026-07-15 (30 days away)
    expect(hba1c("2026-01-14").status).toBe("ok");
    expect(hba1c("2026-01-13").status).toBe("due_soon");
  });

  test("an annual check done exactly a year ago is due today; a day before is overdue", () => {
    const uacr = (date) => gap(gapsOf(diabetic({ UACR: [lab(date, 20)] })), "uacr-annual");
    expect(uacr("2025-06-15").status).toBe("due_soon");
    expect(uacr("2025-06-14")).toMatchObject({ status: "overdue", daysOverdue: 1 });
  });

  test("a recent result is ok", () => {
    expect(hba1c("2026-06-14").status).toBe("ok");
  });

  test("the newest result counts, whatever order the results come in", () => {
    const labs = { HBA1C: [lab("2026-06-01", 6.8), lab("2024-01-01", 9)] };
    expect(gap(gapsOf(diabetic(labs)), "hba1c-monitoring").status).toBe("ok");
  });
});

describe("HbA1c above goal is checked every three months", () => {
  const status = (value, date = "2026-03-14") => gap(gapsOf(diabetic({ HBA1C: [lab(date, value)] })), "hba1c-monitoring");

  test("a last value above 7% shortens the interval to 91 days", () => {
    const g = status(7.4);
    expect(g.status).toBe("overdue");
    expect(g.daysOverdue).toBe(2);
    expect(g.why).toMatch(/every 91 days because the last value, 7.4, is above 7/);
  });

  test("the same date with a value of 7.0 keeps the six-month interval", () => {
    expect(status(7).status).toBe("ok");
    expect(status(6.8).status).toBe("ok");
  });
});

describe("lipid profile", () => {
  const lipids = (labs) => gap(gapsOf(diabetic(labs)), "lipids-annual");

  test("total cholesterol alone is not a profile", () => {
    expect(lipids({ CHOL: [lab("2026-05-01", 200)] }).status).toBe("overdue");
  });

  test("total cholesterol with HDL on the same day, or an LDL, is", () => {
    expect(lipids({ CHOL: [lab("2026-05-01", 200)], HDL: [lab("2026-05-01", 45)] }).status).toBe("ok");
    expect(lipids({ LDL: [lab("2026-05-01", 110)] }).status).toBe("ok");
  });

  test("cholesterol and HDL on different days do not combine", () => {
    expect(lipids({ CHOL: [lab("2026-05-01", 200)], HDL: [lab("2026-05-02", 45)] }).status).toBe("overdue");
    expect(measureEvents({ kind: "lipidPanel" }, diabetic({ CHOL: [lab("2026-05-01", 200)], HDL: [lab("2026-05-02", 45)] }))).toEqual([]);
  });
});

describe("blood pressure control", () => {
  const control = (bps) => gap(gapsOf(facts({ bps })), "bp-uncontrolled");

  test("two readings in a row at or above 140/90 is overdue (not controlled)", () => {
    const g = control([bp("2026-03-01", 150, 95), bp("2026-05-01", 142, 85)]);
    expect(g.status).toBe("overdue");
    expect(g.why).toMatch(/2026-03-01: 150\/95; 2026-05-01: 142\/85/);
  });

  test("a diastolic of 90 alone counts as uncontrolled", () => {
    expect(control([bp("2026-03-01", 130, 90), bp("2026-05-01", 128, 91)]).status).toBe("overdue");
  });

  test("139/89 is not uncontrolled", () => {
    expect(control([bp("2026-03-01", 139, 89), bp("2026-05-01", 139, 89)]).status).toBe("ok");
  });

  test("only the latest raised: due soon, asking for a repeat", () => {
    const g = control([bp("2026-03-01", 124, 80), bp("2026-05-01", 150, 95)]);
    expect(g.status).toBe("due_soon");
    expect(g.why).toMatch(/repeat it to confirm/);
  });

  test("a controlled latest reading is ok even after a high one", () => {
    expect(control([bp("2026-03-01", 150, 95), bp("2026-05-01", 124, 80)]).status).toBe("ok");
  });

  test("a single reading cannot judge control", () => {
    expect(control([bp("2026-05-01", 160, 100)]).status).toBe("unknown");
  });

  test("only the last two readings matter", () => {
    expect(control([bp("2026-01-01", 170, 100), bp("2026-03-01", 120, 80), bp("2026-05-01", 118, 78)]).status).toBe("ok");
  });

  test("no readings: the rule does not apply", () => {
    expect(control([])).toBeUndefined();
  });
});

describe("kidney function recheck while eGFR is falling", () => {
  const QUARTERLY = ["2023-01-01", "2023-04-01", "2023-07-01", "2023-10-01", "2024-01-01", "2024-04-01", "2024-07-01", "2024-10-01", "2025-01-01"];
  const creat = QUARTERLY.map((d, i) => lab(d, [1.0, 1.05, 1.1, 1.2, 1.25, 1.35, 1.4, 1.5, 1.6][i]));

  test("applies when eGFR is falling and nothing marks diabetes; overdue when the last result is over a year old", () => {
    const g = gap(gapsOf(facts({ labs: { CREAT: creat } })), "egfr-declining-recheck");
    expect(g.status).toBe("overdue");
    expect(g.appliesBecause).toMatch(/eGFR trend is falling/);
  });

  test("does not apply to a patient with diabetes, whose annual rule already covers it", () => {
    const gaps = gapsOf(diabetic({ CREAT: creat }));
    expect(gap(gaps, "egfr-declining-recheck")).toBeUndefined();
    expect(gap(gaps, "egfr-annual").status).toBe("overdue");
  });

  test("does not apply to a flat eGFR", () => {
    const flat = QUARTERLY.map((d, i) => lab(d, [1.0, 1.02, 1.0, 1.01, 1.0, 1.02, 1.0, 1.01, 1.0][i]));
    expect(gap(gapsOf(facts({ labs: { CREAT: flat } })), "egfr-declining-recheck")).toBeUndefined();
  });
});

describe("ordering and configuration", () => {
  test("overdue gaps come first, longest overdue before shorter, never-measured before both", () => {
    const labs = { HBA1C: [lab("2025-01-01", 6.8)], UACR: [lab("2025-06-01", 20)], EGFR: [] };
    const gaps = gapsOf(diabetic(labs));
    expect(gaps[0].lastDone).toBeNull();
    const overdue = gaps.filter((g) => g.status === "overdue" && g.daysOverdue != null).map((g) => g.daysOverdue);
    expect(overdue).toEqual([...overdue].sort((a, b) => b - a));
  });

  test("an interval can be overridden per rule without changing code", () => {
    const labs = { HBA1C: [lab("2026-05-01", 6.8)] };
    expect(gap(gapsOf(diabetic(labs)), "hba1c-monitoring").status).toBe("ok");
    expect(gap(gapsOf(diabetic(labs), { overrides: { "hba1c-monitoring": { maxIntervalDays: 30 } } }), "hba1c-monitoring").status).toBe("overdue");
  });

  test("does not mutate its input", () => {
    const f = diabetic({ HBA1C: [lab("2025-01-01", 6.8)] }, [bp("2026-05-01", 150, 95), bp("2026-06-01", 150, 95)]);
    const copy = JSON.parse(JSON.stringify(f));
    gapsOf(f);
    expect(JSON.parse(JSON.stringify(f))).toEqual(copy);
  });

  test("reports the local day it was judged on", () => {
    expect(evaluateCareGaps(facts(), { now: NOW }).asOf).toBe("2026-06-15T00:00:00.000Z");
  });
});
