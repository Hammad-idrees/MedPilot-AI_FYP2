const { evaluateCareGaps, measureEvents } = require("../utils/careGaps");
const { CARE_GAP_RULES } = require("../data/careGapRules");
const { egfrCkdEpi2021 } = require("../utils/guidelines");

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

describe("HbA1c not at goal is checked every three months", () => {
  const status = (value, date = "2026-03-14") => gap(gapsOf(diabetic({ HBA1C: [lab(date, value)] })), "hba1c-monitoring");

  test("a last value above 7% shortens the interval to 91 days", () => {
    const g = status(7.4);
    expect(g.status).toBe("overdue");
    expect(g.daysOverdue).toBe(2);
    expect(g.why).toMatch(/every 91 days because the last value, 7.4, is 7 or above/);
  });

  test("exactly 7.0 is not at goal (ADA 6.3a: under 7%), so it is also checked every 91 days", () => {
    const g = status(7);
    expect(g.status).toBe("overdue");
    expect(g.daysOverdue).toBe(2);
    expect(g.why).toMatch(/every 91 days because the last value, 7, is 7 or above/);
  });

  test("6.9 is at goal and keeps the six-month interval", () => {
    expect(status(6.9).status).toBe("ok");
    expect(status(6.8).status).toBe("ok");
  });

  test("the rule and its note say that 7.0 is not at goal", () => {
    const rule = CARE_GAP_RULES.find((r) => r.id === "hba1c-monitoring");
    expect(rule.tighten.whenLastAtLeast).toBe(7);
    expect(rule.note).toMatch(/7\.0% or more counts as not at goal/);
  });
});

describe("blood pressure reading: at least every 6 months (ADA 10.1)", () => {
  const reading = (date) => gap(gapsOf(diabetic({}, [bp(date, 120, 80)])), "bp-measured");

  test("the rule cites recommendation 10.1 and uses 183 days", () => {
    const rule = CARE_GAP_RULES.find((r) => r.id === "bp-measured");
    expect(rule.maxIntervalDays).toBe(183);
    expect(rule.source).toMatch(/10\.1.*every routine clinical visit, or at least every 6 months/);
    expect(rule.source).not.toMatch(/not in the 2025 or 2026 text|confirmed only in older/);
    expect(rule.note).toMatch(/6-month cap/);
  });

  test("a reading 183 days ago is due today, not overdue", () => {
    const g = reading("2025-12-14"); // 2026-06-15 minus 183 days
    expect(g.status).toBe("due_soon");
    expect(g.daysOverdue).toBeNull();
    expect(g.why).toMatch(/due today/);
  });

  test("a reading 184 days ago is one day overdue", () => {
    const g = reading("2025-12-13");
    expect(g.status).toBe("overdue");
    expect(g.daysOverdue).toBe(1);
  });

  test("a reading from 8 months ago, which the old 12-month proxy accepted, is now overdue", () => {
    expect(reading("2025-10-15").status).toBe("overdue");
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

describe("kidney recheck interval follows the GFR category (KDIGO 2024 Figure 13)", () => {
  const EARLIER = ["2023-01-01", "2023-04-01", "2023-07-01", "2023-10-01", "2024-01-01", "2024-04-01", "2024-07-01", "2024-10-01"];
  const LAST_DAY = "2025-01-01";
  const egfrOn = (creatinine, date) => {
    const born = new Date("1960-01-01T00:00:00Z");
    const at = new Date(`${date}T00:00:00Z`);
    const age = at.getUTCFullYear() - born.getUTCFullYear() - (at.getUTCMonth() < born.getUTCMonth() ? 1 : 0);
    return egfrCkdEpi2021({ creatinine, age, gender: "MALE" });
  };
  // The smallest creatinine (steps of 0.01 mg/dL) whose eGFR is under `target`; one step lower the eGFR is `target` or more.
  const firstCreatinineBelow = (target, date) => {
    let c = 0.5;
    while (egfrOn(c, date) >= target) c = Math.round((c + 0.01) * 100) / 100;
    return c;
  };
  const justBelow = (target, date = LAST_DAY) => firstCreatinineBelow(target, date);
  const atOrAbove = (target, date = LAST_DAY) => Math.round((firstCreatinineBelow(target, date) - 0.01) * 100) / 100;

  // A creatinine series rising steadily (so eGFR falls) and ending in `finalCreatinine` on `lastDay`.
  const series = (finalCreatinine, lastDay) => {
    const dates = [...EARLIER, lastDay];
    return dates.map((d, i) => lab(d, 0.9 + ((finalCreatinine - 0.9) * i) / (dates.length - 1)));
  };
  const recheck = (finalCreatinine, { lastDay = LAST_DAY, ...options } = {}) =>
    gap(gapsOf(facts({ labs: { CREAT: series(finalCreatinine, lastDay) } }), options), "egfr-declining-recheck");
  const intervalDays = (g) => Math.round((new Date(g.dueBy) - new Date(g.lastDone)) / 86400000);

  test("the helpers sit on the category boundaries", () => {
    expect(egfrOn(atOrAbove(45), LAST_DAY)).toBeGreaterThanOrEqual(45);
    expect(egfrOn(justBelow(45), LAST_DAY)).toBeLessThan(45);
    expect(egfrOn(atOrAbove(30), LAST_DAY)).toBeGreaterThanOrEqual(30);
    expect(egfrOn(justBelow(30), LAST_DAY)).toBeLessThan(30);
  });

  test("eGFR 45 or more: 365 days", () => {
    const g = recheck(atOrAbove(45));
    expect(intervalDays(g)).toBe(365);
    expect(g.why).toMatch(/at least every 365 days/);
    expect(intervalDays(recheck(atOrAbove(60)))).toBe(365);
  });

  test("eGFR just under 45 and down to 30: 183 days, with the KDIGO reason", () => {
    const g = recheck(justBelow(45));
    expect(intervalDays(g)).toBe(183);
    expect(g.why).toMatch(/every 183 days because the latest eGFR, 4[45](\.\d)?, is under 45 \(KDIGO 2024 Figure 13 minimum for the GFR category, albuminuria not considered\)/);
    expect(intervalDays(recheck(atOrAbove(30)))).toBe(183);
  });

  test("eGFR just under 30: 91 days, with the KDIGO reason", () => {
    const g = recheck(justBelow(30));
    expect(intervalDays(g)).toBe(91);
    expect(g.why).toMatch(/every 91 days because the latest eGFR, 29(\.\d)?, is under 30 \(KDIGO 2024 Figure 13 minimum for the GFR category, albuminuria not considered\)/);
    expect(intervalDays(recheck(justBelow(15)))).toBe(91);
  });

  test("the status follows the stage interval: 100 days after the last result is overdue for eGFR under 30 but fine at 45 or more", () => {
    const lastDay = "2026-03-07"; // 100 days before 2026-06-15
    const stage4 = recheck(justBelow(30, lastDay), { lastDay });
    expect(stage4).toMatchObject({ status: "overdue", daysOverdue: 9 });
    expect(recheck(atOrAbove(45, lastDay), { lastDay }).status).toBe("ok");
    // 181 days after the last result: still fine at 365 days, due in 2 days at 183
    const halfYear = "2025-12-16";
    expect(recheck(atOrAbove(45, halfYear), { lastDay: halfYear }).status).toBe("ok");
    expect(recheck(justBelow(45, halfYear), { lastDay: halfYear })).toMatchObject({ status: "due_soon" });
  });

  test("a clinic override replaces the base interval and the shorter stage interval still applies below it", () => {
    const override = (maxIntervalDays) => ({ overrides: { "egfr-declining-recheck": { maxIntervalDays } } });
    // a longer override wins over the 365 default for a mild eGFR, but a stage 4 result is still capped at 91
    expect(intervalDays(recheck(atOrAbove(60), override(500)))).toBe(500);
    expect(intervalDays(recheck(justBelow(30), override(500)))).toBe(91);
    expect(intervalDays(recheck(justBelow(45), override(500)))).toBe(183);
    // a shorter override wins everywhere
    expect(intervalDays(recheck(atOrAbove(60), override(120)))).toBe(120);
    expect(intervalDays(recheck(justBelow(30), override(60)))).toBe(60);
  });

  test("the rule cites KDIGO Figure 13 and Practice Points 2.1.1 and 2.1.2, and ADA 11.12a (11.9 only as the 2025 number)", () => {
    const { source, note } = CARE_GAP_RULES.find((r) => r.id === "egfr-declining-recheck");
    expect(source).toMatch(/Figure 13/);
    expect(source).toMatch(/2\.1\.1/);
    expect(source).toMatch(/2\.1\.2/);
    expect(source).toMatch(/11\.12a/);
    expect(source).toMatch(/\(11\.9 in the 2025 edition\)/);
    expect(source).toMatch(/albuminuria not considered/);
    expect(source).not.toMatch(/not read directly/);
    expect(note).toMatch(/365-day base/);
  });
});

describe("source wording of the other rules", () => {
  const rule = (id) => CARE_GAP_RULES.find((r) => r.id === id);

  test("the lipid rule keeps the 2026 numbers and adds the 2025 ones", () => {
    expect(rule("lipids-annual").source).toMatch(/10\.16.*10\.17.*10\.17 and 10\.18 in the 2025 edition/s);
  });

  test("the uncontrolled blood pressure rule says 140/90 is lenient against ADA 10.4 and 10.6", () => {
    const { source, note } = rule("bp-uncontrolled");
    expect(source).toMatch(/10\.4.*130\/80/s);
    expect(source).toMatch(/10\.6.*130\/80 or more/s);
    expect(source + note).toMatch(/lenient/);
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
