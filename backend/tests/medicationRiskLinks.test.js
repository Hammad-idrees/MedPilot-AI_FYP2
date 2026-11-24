const { buildMedicationRisks, crclSeries } = require("../utils/medicationRiskLinks");

const NOW = new Date("2026-11-24T12:00:00Z");
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000);
const drug = (drugName, dose = "500 mg", frequency = "Twice daily") => ({ drugName, dose, route: "Oral", frequency, duration: "30 days" });
const prescription = (id, ago, ...drugs) => ({ id, createdAt: daysAgo(ago), drugs });
const series = (values, spacingDays = 90, lastAgo = 10) => values.map((value, i) => ({ date: daysAgo(lastAgo + (values.length - 1 - i) * spacingDays), value }));

const data = (overrides = {}) => ({ prescriptions: [], crcl: [], egfr: null, potassium: null, bp: [], hba1c: null, ...overrides });
const risks = (overrides) => buildMedicationRisks(data(overrides), NOW);
const bp = (ago, systolic, diastolic) => ({ date: daysAgo(ago), systolic, diastolic });
const flagsFor = (result, signal) => result.flags.filter((f) => f.signal === signal);

describe("renal thresholds", () => {
  // falling about 8 mL/min a year, last value 44: heads for the metformin limit of 30 in about 21 months
  const decline = [66, 62, 58, 54, 50, 46, 44].map((value, i, all) => ({ date: daysAgo(10 + (all.length - 1 - i) * 90), value }));

  test("a falling clearance projects when it may reach the limit, asks for a review and shows the evidence", () => {
    const result = risks({ prescriptions: [prescription(1, 60, drug("Metformin"))], crcl: decline, egfr: { value: 41, date: daysAgo(10) } });
    const [flag] = flagsFor(result, "renal_threshold_approaching");
    expect(flag).toMatchObject({ drug: "Metformin", severity: "info", prescribedOn: daysAgo(60).toISOString().slice(0, 10) });
    expect(flag.message).toMatch(/^Review Metformin/);
    expect(flag.message).toMatch(/below 30 mL\/min in roughly \d+ months/);
    expect(flag.message).toMatch(/not a forecast/);
    expect(flag.evidence.map((e) => e.measure)).toEqual(["Creatinine clearance (Cockcroft-Gault)", "eGFR (CKD-EPI 2021)", "Trend in creatinine clearance"]);
    expect(flag.evidence[0]).toMatchObject({ value: 44, unit: "mL/min" });
    expect(flag.source).toMatch(/renalRules/);
  });

  test("a dose already above the limit for the latest clearance is quoted from the existing dosing rules", () => {
    const result = risks({ prescriptions: [prescription(1, 30, drug("Metformin", "1000 mg", "Twice daily"))], crcl: series([40, 40, 40]) });
    const [flag] = flagsFor(result, "renal_threshold_crossed");
    expect(flag.severity).toBe("critical");
    expect(flag.message).toMatch(/^Review Metformin/);
    expect(flag.message).toMatch(/exceeds the 1000 mg\/day limit/);
  });

  test("a drug to avoid under 30 is flagged for review once the latest clearance is under 30", () => {
    const result = risks({ prescriptions: [prescription(1, 20, drug("Ibuprofen", "400 mg", "Three times daily"))], crcl: series([35, 30, 25]) });
    expect(flagsFor(result, "renal_threshold_crossed")[0]).toMatchObject({ severity: "critical", drug: "Ibuprofen" });
  });

  test("a stable good clearance gives no flag, and the drug is shown as considered", () => {
    const result = risks({ prescriptions: [prescription(1, 20, drug("Metformin"))], crcl: series([85, 84, 86, 85]) });
    expect(result.flags).toEqual([]);
    expect(result.reviewed[0]).toMatchObject({ drug: "Metformin", recognised: true, flagged: false, signalsConsidered: ["renal_threshold"] });
  });

  test("a clearance that is not heading towards the limit within 24 months gives no projection", () => {
    const slow = [80, 79.5, 79, 78.5, 78].map((value, i, all) => ({ date: daysAgo(10 + (all.length - 1 - i) * 120), value }));
    expect(risks({ prescriptions: [prescription(1, 20, drug("Metformin"))], crcl: slow }).flags).toEqual([]);
  });

  test("the crossed-limit message is attributed to the drug rules and does not tell anyone to stop or halve a drug", () => {
    const result = risks({ prescriptions: [prescription(1, 20, drug("Ibuprofen", "400 mg", "Three times daily"))], crcl: series([35, 30, 25]) });
    const [flag] = flagsFor(result, "renal_threshold_crossed");
    expect(flag.message).toContain("the drug rules list 30 mL/min as the level below which this medicine is to be avoided");
    expect(flag.message).toMatch(/Note in the rules:/);
    expect(flag.message).not.toMatch(/should be avoided at/);
  });

  test("a creatinine result more than a year old is not compared with the limits, and that is said", () => {
    const old = [60, 58, 56].map((value, i) => ({ date: daysAgo(500 + (2 - i) * 60), value }));
    const result = risks({ prescriptions: [prescription(1, 20, drug("Metformin"))], crcl: old });
    expect(result.flags).toEqual([]);
    expect(result.signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "renal_threshold", reason: expect.stringMatching(/more than a year old/) })]);
  });

  test("without a computed clearance the renal limits are reported as not evaluated rather than skipped silently", () => {
    const result = risks({ prescriptions: [prescription(1, 20, drug("Metformin"))] });
    expect(result.flags).toEqual([]);
    expect(result.signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "renal_threshold" })]);
  });

  test("a drug with no renal rule and no class raises nothing even with a poor clearance", () => {
    const result = risks({ prescriptions: [prescription(1, 20, drug("Paracetamol", "500 mg", "Three times daily"))], crcl: series([30, 25, 20]) });
    expect(result.flags).toEqual([]);
    expect(result.reviewed[0].signalsConsidered).toEqual([]);
    expect(result.notChecked).toEqual([]);
  });

  test("NSAIDs get no flag for an eGFR under 60 because no such rule exists", () => {
    const result = risks({ prescriptions: [prescription(1, 20, drug("Ibuprofen", "400 mg", "Twice daily"))], crcl: series([55, 55, 55]), egfr: { value: 52, date: daysAgo(5) } });
    expect(result.flags).toEqual([]);
    expect(result.knownLimits.join(" ")).toMatch(/NSAIDs with an eGFR under 60 are not flagged/);
  });
});

describe("potassium with ACE inhibitors, ARBs and spironolactone", () => {
  const k = (flag, value, ago = 20) => ({ value, flag, date: daysAgo(ago) });

  test.each([
    ["HIGH", "warning", "Lisinopril"],
    ["CRITICAL_HIGH", "critical", "Losartan"],
    ["HIGH", "warning", "Spironolactone"],
  ])("a %s potassium on %s is a %s review flag", (flag, severity, name) => {
    const result = risks({ prescriptions: [prescription(1, 40, drug(name, "10 mg", "Once daily"))], potassium: k(flag, 5.9) });
    const [item] = flagsFor(result, "potassium_high");
    expect(item).toMatchObject({ severity, drug: name });
    expect(item.message).toMatch(/^Review /);
    expect(item.evidence[0]).toMatchObject({ measure: "Potassium", value: 5.9, unit: "mmol/L" });
  });

  test("a normal potassium gives no flag", () => {
    expect(risks({ prescriptions: [prescription(1, 40, drug("Lisinopril", "10 mg", "Once daily"))], potassium: k("NORMAL", 4.2) }).flags).toEqual([]);
  });

  test("a potassium result older than a year is not used, and that is said", () => {
    const result = risks({ prescriptions: [prescription(1, 40, drug("Lisinopril", "10 mg", "Once daily"))], potassium: k("HIGH", 6, 400) });
    expect(flagsFor(result, "potassium_high")).toEqual([]);
    expect(result.signalsNotEvaluated.map((s) => s.signal)).toContain("potassium_high");
  });

  test("a potassium with no lab flag is compared with the registry range instead of being ignored", () => {
    const withoutRange = (value) => risks({ prescriptions: [prescription(1, 40, drug("Lisinopril", "10 mg", "Once daily"))], potassium: { value, flag: "NO_REFERENCE", date: daysAgo(5) } });
    expect(withoutRange(6.8).flags[0].severity).toBe("critical");
    expect(withoutRange(5.4).flags[0].severity).toBe("warning");
    expect(withoutRange(4.4).flags).toEqual([]);
  });

  test("a potassium flag is not attached to a drug that is not in these classes", () => {
    expect(risks({ prescriptions: [prescription(1, 40, drug("Amlodipine", "5 mg", "Once daily"))], potassium: k("HIGH", 6) }).flags).toEqual([]);
  });
});

describe("blood pressure above 140/90 while on a blood pressure medicine", () => {
  const rx = prescription(1, 120, drug("Amlodipine", "5 mg", "Once daily"));

  test("two readings after the prescription, both at or above 140/90, ask for a review", () => {
    const result = risks({ prescriptions: [rx], bp: [bp(90, 150, 95), bp(30, 148, 92)] });
    const [flag] = flagsFor(result, "bp_uncontrolled_on_treatment");
    expect(flag.message).toMatch(/^Review Amlodipine if it is prescribed for blood pressure/);
    expect(flag.evidence.map((e) => e.value)).toEqual(["150/95", "148/92"]);
  });

  test.each([
    ["only one reading", [bp(30, 160, 100)]],
    ["the latest reading is controlled", [bp(90, 150, 95), bp(30, 128, 80)]],
    ["one reading was taken before the prescription", [bp(150, 160, 100), bp(30, 150, 95)]],
    ["readings without a diastolic value", [{ date: daysAgo(90), systolic: 160, diastolic: null }, { date: daysAgo(30), systolic: 160, diastolic: null }]],
  ])("no flag when %s", (_name, readings) => {
    expect(risks({ prescriptions: [rx], bp: readings }).flags).toEqual([]);
  });

  test("readings less than 28 days after the prescription are not used, and that is said", () => {
    const result = risks({ prescriptions: [prescription(1, 40, drug("Amlodipine", "5 mg", "Once daily"))], bp: [bp(30, 160, 100), bp(10, 160, 100)] });
    expect(result.flags).toEqual([]);
    expect(result.signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "bp_uncontrolled_on_treatment", reason: expect.stringMatching(/at least 28 days/) })]);
  });

  test("fewer than two readings is reported as not evaluated rather than silently fine", () => {
    const result = risks({ prescriptions: [rx], bp: [bp(30, 160, 100)] });
    expect(result.signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "bp_uncontrolled_on_treatment", reason: expect.stringMatching(/Fewer than two/) })]);
  });

  test("a reading with a missing systolic value is not used", () => {
    const result = risks({ prescriptions: [rx], bp: [bp(90, 150, 95), { date: daysAgo(30), systolic: null, diastolic: 99 }] });
    expect(result.flags).toEqual([]);
  });

  test("a drug that is not a blood pressure medicine does not get the flag", () => {
    const result = risks({ prescriptions: [prescription(1, 120, drug("Paracetamol"))], bp: [bp(90, 160, 100), bp(30, 160, 100)] });
    expect(result.flags).toEqual([]);
  });
});

describe("HbA1c above goal on a sulfonylurea", () => {
  const rx = prescription(1, 150, drug("Gliclazide", "80 mg", "Twice daily"));

  test("an HbA1c of 7% or more after the prescription asks for a review", () => {
    const [flag] = flagsFor(risks({ prescriptions: [rx], hba1c: { value: 8.1, date: daysAgo(20) } }), "hba1c_above_goal");
    expect(flag).toMatchObject({ severity: "info", drug: "Gliclazide" });
    expect(flag.message).toMatch(/^Review Gliclazide/);
    expect(flag.message).toMatch(/goal is individual/);
  });

  test.each([
    ["at goal", { value: 6.6, date: daysAgo(20) }],
    ["measured before the prescription", { value: 9, date: daysAgo(200) }],
    ["no HbA1c in the record", null],
    ["only 80 days after the prescription", { value: 9, date: daysAgo(70) }],
  ])("no flag when the HbA1c is %s", (_name, hba1c) => {
    expect(flagsFor(risks({ prescriptions: [rx], hba1c }), "hba1c_above_goal")).toEqual([]);
  });

  test("a missing HbA1c, or one too soon after the prescription, is reported as not evaluated with the reason", () => {
    expect(risks({ prescriptions: [rx] }).signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "hba1c_above_goal", reason: expect.stringMatching(/No HbA1c/) })]);
    const tooSoon = risks({ prescriptions: [rx], hba1c: { value: 9, date: daysAgo(70) } });
    expect(tooSoon.signalsNotEvaluated).toEqual([expect.objectContaining({ signal: "hba1c_above_goal", reason: expect.stringMatching(/less than 90 days/) })]);
  });

  test("exactly 90 days after the prescription counts, and 7.0 is at or above the goal", () => {
    const [flag] = risks({ prescriptions: [rx], hba1c: { value: 7, date: daysAgo(60) } }).flags;
    expect(flag.message).toMatch(/at or above the common 7% goal/);
  });

  test("a repeat prescription does not restart the clock: treatment is dated from the first prescription in the window", () => {
    const repeat = [prescription(2, 10, drug("Gliclazide", "80 mg", "Twice daily")), prescription(1, 150, drug("Gliclazide", "80 mg", "Twice daily"))];
    const result = risks({ prescriptions: repeat, hba1c: { value: 8.5, date: daysAgo(30) } });
    expect(result.flags).toHaveLength(1);
    expect(result.flags[0].prescribedOn).toBe(daysAgo(10).toISOString().slice(0, 10));
  });

  test("metformin is not linked to HbA1c because the drug database has no antidiabetic class for it", () => {
    const result = risks({ prescriptions: [prescription(1, 100, drug("Metformin"))], hba1c: { value: 9, date: daysAgo(20) }, crcl: series([85, 84, 86]) });
    expect(flagsFor(result, "hba1c_above_goal")).toEqual([]);
    expect(result.knownLimits.join(" ")).toMatch(/sulfonylureas only/);
  });
});

describe("drugs the database does not know", () => {
  test("an unrecognised drug is listed as not checked, never dropped", () => {
    const result = risks({ prescriptions: [prescription(1, 30, drug("Zorbex 50 mg"))] });
    expect(result.notChecked).toEqual([expect.objectContaining({ drug: "Zorbex 50 mg", prescribedOn: daysAgo(30).toISOString().slice(0, 10) })]);
    expect(result.notChecked[0].reason).toMatch(/not a finding that it is safe/);
    expect(result.reviewed[0]).toMatchObject({ recognised: false, flagged: false });
  });

  test("a combination with one unknown part is listed, and the known part is still reviewed", () => {
    const result = risks({ prescriptions: [prescription(1, 30, drug("Losartan + Zorbex", "50 mg", "Once daily"))], potassium: { value: 5.8, flag: "HIGH", date: daysAgo(5) } });
    expect(result.notChecked[0].unrecognised).toEqual(["zorbex"]);
    expect(flagsFor(result, "potassium_high")).toHaveLength(1);
  });

  test("a name with no Latin letters is reported as written", () => {
    const result = risks({ prescriptions: [prescription(1, 30, drug("دوا"))] });
    expect(result.notChecked.map((n) => n.drug)).toEqual(["دوا"]);
  });
});

describe("which prescriptions are read", () => {
  test("a prescription older than 180 days is ignored; one at 179 days is read", () => {
    const old = risks({ prescriptions: [prescription(1, 181, drug("Zorbex"))] });
    expect(old.reviewed).toEqual([]);
    expect(risks({ prescriptions: [prescription(1, 179, drug("Zorbex"))] }).notChecked).toHaveLength(1);
  });

  test("the same drug prescribed twice is reviewed once, from the newest prescription", () => {
    const result = risks({ prescriptions: [prescription(2, 10, drug("Metformin")), prescription(1, 100, drug("metformin"))], crcl: series([85, 85, 85]) });
    expect(result.reviewed).toHaveLength(1);
    expect(result.reviewed[0].prescribedOn).toBe(daysAgo(10).toISOString().slice(0, 10));
  });

  test("a brand name is matched through the drug database aliases", () => {
    const result = risks({ prescriptions: [prescription(1, 10, drug("Glucophage"))], crcl: series([85, 85, 85]) });
    expect(result.notChecked).toEqual([]);
    expect(result.reviewed[0].signalsConsidered).toEqual(["renal_threshold"]);
  });

  test("no prescriptions gives empty lists and the limits", () => {
    const result = risks();
    expect(result).toMatchObject({ flags: [], notChecked: [], reviewed: [], windowDays: 180 });
    expect(result.knownLimits.length).toBeGreaterThan(3);
  });
});

describe("wording", () => {
  test("every flag asks for a review and none tells anyone to stop or change a drug", () => {
    const result = risks({
      prescriptions: [prescription(1, 100, drug("Metformin", "1000 mg", "Twice daily"), drug("Lisinopril", "10 mg", "Once daily"), drug("Gliclazide", "80 mg", "Twice daily"), drug("Amlodipine", "5 mg", "Once daily"))],
      crcl: series([40, 38, 36]),
      potassium: { value: 6, flag: "HIGH", date: daysAgo(5) },
      hba1c: { value: 8.5, date: daysAgo(10) },
      bp: [bp(60, 150, 95), bp(20, 152, 96)],
    });
    expect(result.flags.length).toBeGreaterThanOrEqual(4);
    for (const flag of result.flags) {
      expect(flag.message).toMatch(/^Review /);
      expect(flag.message).not.toMatch(/\b(stop|discontinue|switch to|increase the dose|you should)\b/i);
      expect(flag.evidence.length).toBeGreaterThan(0);
      expect(flag).toEqual(expect.objectContaining({ id: expect.any(String), drug: expect.any(String), signal: expect.any(String), source: expect.any(String) }));
    }
  });

  test("flags are ordered critical, warning, info", () => {
    const result = risks({
      prescriptions: [prescription(1, 100, drug("Metformin", "1000 mg", "Twice daily"), drug("Lisinopril", "10 mg", "Once daily"))],
      crcl: series([40, 40, 40]),
      potassium: { value: 5.8, flag: "HIGH", date: daysAgo(5) },
    });
    const order = ["critical", "warning", "info"];
    const severities = result.flags.map((f) => order.indexOf(f.severity));
    expect(severities).toEqual([...severities].sort((a, b) => a - b));
  });
});

describe("crclSeries", () => {
  const creatinine = [
    { date: daysAgo(400), value: 1.0 },
    { date: daysAgo(10), value: 1.4 },
  ];

  test("applies Cockcroft-Gault with the patient's age at each date", () => {
    const result = crclSeries({ creatinine, dateOfBirth: new Date("1960-01-01"), gender: "MALE", weightKg: 80 });
    expect(result).toHaveLength(2);
    expect(result[1].value).toBeLessThan(result[0].value);
    // (140 - 66) * 80 / (72 * 1.4) = 58.7 for the newer result
    expect(result[1].value).toBeCloseTo(58.7, 1);
  });

  test.each([
    ["no weight", { weightKg: null }],
    ["no creatinine", { creatinine: [] }],
  ])("is empty with %s", (_name, change) => {
    expect(crclSeries({ creatinine, dateOfBirth: new Date("1960-01-01"), gender: "MALE", weightKg: 80, ...change })).toEqual([]);
  });
});
