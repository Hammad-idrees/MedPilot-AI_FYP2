const { evaluateDosing, parseDose, dosesPerDay } = require("../utils/dosing");
const { runSafetyCheck } = require("../utils/medicationSafety");
const { WEIGHT_DOSE } = require("../data/weightDosing");
const { DOSE_GUIDE } = require("../data/drugDatabase");

const rx = (drugName, dose, frequency = "Once daily") => ({ drugName, dose, frequency, route: "Oral" });
const has = (flags, prefix) => flags.some((f) => f.id.startsWith(prefix));
const find = (flags, prefix) => flags.find((f) => f.id.startsWith(prefix));

describe("weight-based dosing (adults)", () => {
  test("a daily dose inside the per-kg range is reported with its mg/kg and raises no flag", () => {
    const { rows, flags, unchecked } = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: 60 });
    expect(rows[0].perKg).toMatchObject({ mgPerKgDaily: 10, min: 8, max: 12, status: "ok" });
    expect(has(flags, "weightdose:")).toBe(false);
    expect(unchecked).toEqual([]);
  });

  test("a dose above the per-kg range for a light patient is a warning; far above it is critical", () => {
    const warn = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: 40 });
    expect(warn.rows[0].perKg).toMatchObject({ mgPerKgDaily: 15, status: "high" });
    expect(find(warn.flags, "weightdose:rifampicin:high")).toMatchObject({ severity: "warning" });
    expect(find(warn.flags, "weightdose:rifampicin:high").message).toMatch(/15 mg\/kg/);

    // 900 mg for 40 kg = 22.5 mg/kg, more than 1.5 times the upper end
    const critical = evaluateDosing([rx("Rifampicin", "900 mg")], { ageYears: 40, weightKg: 40 });
    expect(find(critical.flags, "weightdose:rifampicin:high").severity).toBe("critical");
  });

  test("a dose below the range is only information", () => {
    const { flags, rows } = evaluateDosing([rx("Isoniazid", "200 mg")], { ageYears: 40, weightKg: 80 });
    expect(rows[0].perKg.status).toBe("low");
    expect(find(flags, "weightdose:isoniazid:low")).toMatchObject({ severity: "info" });
  });

  test("the daily total is used, so twice daily doubles the per-kg dose", () => {
    const { rows } = evaluateDosing([rx("Ethambutol", "400 mg", "Twice daily")], { ageYears: 30, weightKg: 50 });
    expect(rows[0].perKg.mgPerKgDaily).toBe(16);
    expect(rows[0].perKg.status).toBe("ok");
  });

  test("grams are converted: 1 g of pyrazinamide for 50 kg is 20 mg/kg", () => {
    const { rows } = evaluateDosing([rx("Pyrazinamide", "1 g")], { ageYears: 30, weightKg: 50 });
    expect(rows[0].perKg.mgPerKgDaily).toBe(20);
  });

  test("without a recorded weight the per-kg check is not made, and the drug is listed as not checked", () => {
    const { rows, flags, unchecked } = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: null });
    expect(rows[0].perKg).toBeNull();
    expect(has(flags, "weightdose:")).toBe(false);
    expect(unchecked).toEqual([{ drug: "Rifampicin", reason: expect.stringMatching(/weight/i) }]);
  });

  test("a weight that is zero, negative or not a number counts as not recorded", () => {
    for (const weightKg of [0, -5, Number.NaN, "abc"]) {
      const { unchecked } = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg });
      expect(unchecked.map((u) => u.reason).join(" ")).toMatch(/weight/i);
    }
  });

  test("a frequency that cannot be read, or as-needed use, means the daily total and so the per-kg dose cannot be checked", () => {
    const unreadable = evaluateDosing([rx("Rifampicin", "600 mg", "when convenient")], { ageYears: 40, weightKg: 60 });
    expect(unreadable.rows[0].perKg).toBeNull();
    expect(unreadable.unchecked.map((u) => u.reason).join(" ")).toMatch(/how often/i);
    const prn = evaluateDosing([rx("Rifampicin", "600 mg", "As needed (PRN)")], { ageYears: 40, weightKg: 60 });
    expect(prn.unchecked.map((u) => u.reason).join(" ")).toMatch(/how often/i);
  });

  test("the flag id carries the position and the dose, so an acknowledgement cannot be reused after a change", () => {
    const a = find(evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: 40 }).flags, "weightdose:");
    const b = find(evaluateDosing([rx("Rifampicin", "700 mg")], { ageYears: 40, weightKg: 40 }).flags, "weightdose:");
    expect(a.id).toMatch(/^weightdose:rifampicin:high@0:/);
    expect(a.id).not.toBe(b.id);
  });

  test("a drug with no per-kg rule is not asked for a weight", () => {
    const { unchecked, rows } = evaluateDosing([rx("Amoxicillin", "500 mg", "Three times daily")], { ageYears: 40, weightKg: null });
    expect(unchecked).toEqual([]);
    expect(rows[0].perKg ?? null).toBeNull();
  });

  test("every drug with a per-kg rule has an adult range in the dose guide, a plausible range and a source note", () => {
    expect(Object.keys(WEIGHT_DOSE).length).toBeGreaterThan(0);
    for (const [key, rule] of Object.entries(WEIGHT_DOSE)) {
      expect(DOSE_GUIDE[key]).toBeDefined();
      expect(rule.min).toBeGreaterThan(0);
      expect(rule.max).toBeGreaterThanOrEqual(rule.min);
      expect(typeof rule.source).toBe("string");
      expect(rule.source.length).toBeGreaterThan(10);
    }
  });
});

describe("patients under 18", () => {
  test("a child's drug gets no verdict from the adult range: it is listed as not checked, with a visible warning", () => {
    const { rows, flags, unchecked } = evaluateDosing([rx("Amoxicillin", "500 mg", "Three times daily")], { ageYears: 9, weightKg: 28 });
    expect(rows[0].status).toBe("adult-only");
    expect(rows[0].ageNote).toMatch(/under 18/);
    expect(unchecked).toEqual([{ drug: "Amoxicillin", reason: expect.stringMatching(/under 18/) }]);
    expect(find(flags, "dose:paediatric:amoxicillin")).toMatchObject({ severity: "warning" });
  });

  test("a dose below the adult minimum is normal for a child and raises no low-dose flag", () => {
    const { flags } = evaluateDosing([rx("Amoxicillin", "125 mg", "Three times daily")], { ageYears: 4, weightKg: 16 });
    expect(has(flags, "dose:amoxicillin:low")).toBe(false);
  });

  test("a dose above the adult maximum is still flagged for a child, because no child's dose exceeds it", () => {
    const { flags, rows } = evaluateDosing([rx("Amoxicillin", "2 g")], { ageYears: 12, weightKg: 40 });
    expect(rows[0].status).toBe("high");
    expect(has(flags, "dose:amoxicillin:high")).toBe(true);
    expect(find(flags, "dose:amoxicillin:high").message).toMatch(/adult maximum/);
  });

  test("the adult per-kg range is not applied to a child", () => {
    const { rows, flags, unchecked } = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 10, weightKg: 30 });
    expect(rows[0].perKg ?? null).toBeNull();
    expect(has(flags, "weightdose:")).toBe(false);
    expect(unchecked.map((u) => u.reason).join(" ")).toMatch(/under 18/);
  });

  test("17 is a child and 18 is an adult", () => {
    expect(evaluateDosing([rx("Amoxicillin", "500 mg")], { ageYears: 17 }).unchecked).toHaveLength(1);
    expect(evaluateDosing([rx("Amoxicillin", "500 mg")], { ageYears: 18 }).unchecked).toHaveLength(0);
  });

  test("an age that is not known leaves the result exactly as before (adult behaviour)", () => {
    expect(evaluateDosing([rx("Amoxicillin", "500 mg")], {}).unchecked).toEqual([]);
    expect(evaluateDosing([rx("Amoxicillin", "500 mg")], { ageYears: null }).unchecked).toEqual([]);
    expect(evaluateDosing([rx("Amoxicillin", "500 mg")], { ageYears: "x" }).unchecked).toEqual([]);
  });

  test("a topical or inhaled drug is still skipped for a child", () => {
    const gel = { drugName: "Diclofenac", dose: "1 g", route: "Topical", frequency: "Twice daily" };
    expect(evaluateDosing([gel], { ageYears: 9 })).toEqual({ rows: [], flags: [], unchecked: [] });
  });

  test("an unknown drug is listed once, not twice", () => {
    const { unchecked } = evaluateDosing([rx("Clindamycin", "300 mg")], { ageYears: 9 });
    expect(unchecked).toHaveLength(1);
  });
});

// Found by an independent review: a dose or frequency read wrongly gives a wrong mg/kg, and a wrong number that looks
// "low" or "ok" is worse than "could not be read".
describe("doses and frequencies that must not be misread", () => {
  test.each([
    ["60 mg/kg", null],
    ["5 mg/kg", null],
    ["250mg/5ml", null],
    ["10 mg/m2", null],
    ["1.000 mg", null], // a thousands separator or a decimal point: ambiguous, so unreadable
    ["2.500 g", null],
  ])("%s is unreadable", (text, expected) => {
    expect(parseDose(text).value).toBe(expected);
  });

  test.each([
    ["0.125 mg", 0.125],
    ["0.500 mg", 0.5],
    ["1,000 mg", 1000],
    ["1000 mg", 1000],
    ["500-1000 mg", 1000],
    ["450 mg - 900 mg", 900],
    ["500 mg to 1 g", 1000],
    ["500 to 1000 mg", 1000],
    ["1 g - 500 mg", 1],
  ])("%s is read as %p (the higher end of a range)", (text, expected) => {
    expect(parseDose(text).value).toBe(expected);
  });

  test.each([
    ["Once daily for 2 weeks", null],
    ["Twice daily for 1 week", null],
    ["Every 8 hours for 1 week", null],
    ["Three times a day for a week", null],
    ["3 days a week", 3 / 7],
    ["3 times a week", 3 / 7],
    ["Twice weekly", 2 / 7],
    ["Weekly", 1 / 7],
    ["Once daily", 1],
    ["Every 12h", 2],
  ])("the frequency %s is %p doses a day", (text, expected) => {
    expect(dosesPerDay(text)).toBe(expected);
  });

  test("a dose written per kg is not checked, never read as an absolute dose that looks low", () => {
    const { rows, flags, unchecked } = evaluateDosing([rx("Pyrazinamide", "60 mg/kg")], { ageYears: 30, weightKg: 60 });
    expect(rows[0].status).toBe("unknown");
    expect(has(flags, "dose:pyrazinamide:low")).toBe(false);
    expect(rows[0].perKg).toBeNull();
    expect(unchecked.map((u) => u.reason).join(" ")).toMatch(/could not be read/);
  });

  test("a range written with a unit on each end is judged by its upper end", () => {
    // 900 mg is 18 mg/kg for 50 kg, above the 8 to 12 range
    const { rows, flags } = evaluateDosing([rx("Rifampicin", "450 mg - 900 mg")], { ageYears: 30, weightKg: 50 });
    expect(rows[0].perKg).toMatchObject({ mgPerKgDaily: 18, status: "high" });
    expect(has(flags, "weightdose:rifampicin:high")).toBe(true);
  });

  test("a frequency that mixes a daily rate with a duration is not guessed: the drug is listed as not checked", () => {
    const { rows, flags, unchecked } = evaluateDosing([rx("Isoniazid", "300 mg", "Twice daily for 1 week")], { ageYears: 30, weightKg: 60 });
    expect(rows[0].perKg).toBeNull();
    expect(has(flags, "weightdose:")).toBe(false);
    expect(unchecked.map((u) => u.reason).join(" ")).toMatch(/how often/);
  });
});

describe("the weight used, and how the result is shown", () => {
  test("the date the weight was recorded is part of the flag text and the per-kg figures", () => {
    const { rows, flags } = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: 40, weightAsOf: "2026-11-20" });
    expect(rows[0].perKg.weightAsOf).toBe("2026-11-20");
    expect(find(flags, "weightdose:rifampicin:high").message).toMatch(/recorded 2026-11-20/);
  });

  test("the row reports the worst of the range status and the per-kg status", () => {
    // 600 mg is inside the adult range of 450 to 600 mg, but 15 mg/kg for 40 kg is above the per-kg range
    const { rows } = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: 40 });
    expect(rows[0].status).toBe("ok");
    expect(rows[0].perKg.status).toBe("high");
    expect(rows[0].worstStatus).toBe("high");
    const fine = evaluateDosing([rx("Rifampicin", "600 mg")], { ageYears: 40, weightKg: 60 });
    expect(fine.rows[0].worstStatus).toBe("ok");
  });

  test("a child's adult range does not carry a 'worst status' of ok", () => {
    const { rows } = evaluateDosing([rx("Amoxicillin", "500 mg")], { ageYears: 9 });
    expect(rows[0].worstStatus).toBe("adult-only");
  });

  test("the message for a child's dose above the adult maximum does not call the adult maximum a ceiling for children", () => {
    const { flags } = evaluateDosing([rx("Amoxicillin", "2 g")], { ageYears: 12 });
    expect(find(flags, "dose:amoxicillin:high").message).not.toMatch(/no child/i);
    expect(find(flags, "dose:amoxicillin:high").message).toMatch(/paediatric dosing reference/);
  });
});

describe("through the whole safety check", () => {
  const run = (patient, prescription) => runSafetyCheck({ prescription, existingMeds: [], patient, renal: {} });

  test("a child's prescription is never reported as safe, and the drug appears in the unchecked list the save gate uses", () => {
    const out = run({ ageYears: 9, weightKg: 28, allergies: "", chronicDiseases: "" }, [rx("Amoxicillin", "250 mg", "Three times daily")]);
    expect(out.summary.safe).toBe(false);
    expect(out.summary.doseUnchecked).toEqual([{ drug: "Amoxicillin", reason: expect.stringMatching(/under 18/) }]);
    expect(out.doseUnchecked).toEqual(out.summary.doseUnchecked);
  });

  test("the same prescription for an adult is safe", () => {
    const out = run({ ageYears: 40, weightKg: 70, allergies: "", chronicDiseases: "" }, [rx("Amoxicillin", "250 mg", "Three times daily")]);
    expect(out.summary.safe).toBe(true);
  });

  test("a per-kg overdose reaches the flags the UI shows and counts in the summary", () => {
    const out = run({ ageYears: 40, weightKg: 40, allergies: "", chronicDiseases: "" }, [rx("Rifampicin", "900 mg")]);
    expect(out.summary.critical).toBeGreaterThanOrEqual(1);
    expect(has(out.flags, "weightdose:rifampicin:high")).toBe(true);
  });
});
