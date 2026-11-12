const { toClinicalResults, parseReportDate } = require("../utils/ocrLabMapping");

const row = (overrides) => ({
  testCode: "HGB",
  testName: "Hemoglobin",
  numericValue: 13.2,
  unit: "g/dL",
  ...overrides,
});

describe("toClinicalResults", () => {
  test("maps OCR codes onto registry codes", () => {
    const { results, skipped } = toClinicalResults([
      row(),
      row({ testCode: "TRIG", testName: "Triglycerides", numericValue: 180, unit: "mg/dL" }),
      row({ testCode: "CREA", testName: "Creatinine", numericValue: 1.1, unit: "mg/dL" }),
    ]);
    expect(results.map((r) => r.testCode)).toEqual(["HB", "TG", "CREAT"]);
    expect(skipped).toEqual([]);
  });

  test("converts supported alternative units into the registry unit", () => {
    const { results } = toClinicalResults([
      row({ numericValue: 132, unit: "g/L" }),
      row({ testCode: "GLU_F", numericValue: 5.5, unit: "mmol/L" }),
      row({ testCode: "WBC", numericValue: 7200, unit: "/cumm" }),
      row({ testCode: "CREA", numericValue: 88.4, unit: "µmol/L" }),
    ]);
    const byCode = Object.fromEntries(results.map((r) => [r.testCode, r.value]));
    expect(byCode.HB).toBeCloseTo(13.2, 5);
    expect(byCode.GLU_F).toBeCloseTo(99.1, 1);
    expect(byCode.WBC).toBeCloseTo(7.2, 5);
    expect(byCode.CREAT).toBeCloseTo(1.0, 5);
  });

  test("accepts unit spelling variants", () => {
    const { results, skipped } = toClinicalResults([
      row({ testCode: "WBC", numericValue: 7.1, unit: "x10^3/uL" }),
      row({ testCode: "PLT", numericValue: 250, unit: "10^3/µL" }),
      row({ testCode: "ALT", numericValue: 30, unit: "IU/L" }),
      row({ testCode: "TSH", numericValue: 2.1, unit: "uIU/mL" }),
    ]);
    expect(results).toHaveLength(4);
    expect(skipped).toEqual([]);
  });

  test("skips a test the registry does not know, saying why", () => {
    const { results, skipped } = toClinicalResults([row({ testCode: "T3", testName: "Total T3", unit: "ng/dL" })]);
    expect(results).toEqual([]);
    expect(skipped).toEqual([{ testName: "Total T3", reason: "not tracked in the clinical record" }]);
  });

  test("the vitamins and haematinics the scanner reads are now tracked, converting SI units", () => {
    const { results, skipped } = toClinicalResults([
      row({ testCode: "VITD", testName: "Vitamin D", unit: "nmol/L", numericValue: 50 }),
      row({ testCode: "B12", testName: "Vitamin B12", unit: "pmol/L", numericValue: 148 }),
      row({ testCode: "FERR", testName: "Ferritin", unit: "ng/mL", numericValue: 8 }),
    ]);
    expect(skipped).toEqual([]);
    expect(results.map((r) => [r.testCode, r.unit, Math.round(r.value)])).toEqual([
      ["VITD", "ng/mL", 20],
      ["B12", "pg/mL", 201],
      ["FERR", "ng/mL", 8],
    ]);
  });

  test("skips a row whose unit cannot be converted safely rather than mis-flagging it", () => {
    const { results, skipped } = toClinicalResults([row({ unit: "mg/dL", numericValue: 13 })]);
    expect(results).toEqual([]);
    expect(skipped[0].reason).toMatch(/unit/i);
  });

  test("skips rows with no usable number or no code", () => {
    const { results, skipped } = toClinicalResults([
      row({ numericValue: null }),
      row({ numericValue: Number.NaN }),
      row({ testCode: null, testName: "Mystery" }),
    ]);
    expect(results).toEqual([]);
    expect(skipped).toHaveLength(3);
  });

  test("a missing unit is treated as the registry unit only for unitless tests", () => {
    const { results, skipped } = toClinicalResults([row({ unit: "" })]);
    expect(results).toEqual([]);
    expect(skipped).toHaveLength(1);
  });

  test("output carries only what the clinical flagger needs, never the lab's own range", () => {
    const { results } = toClinicalResults([row({ refLow: 12, refHigh: 16 })]);
    expect(results[0]).toEqual({ testCode: "HB", testName: "Hemoglobin", value: 13.2, unit: "g/dL" });
  });
});

describe("parseReportDate", () => {
  const fallback = new Date("2026-10-02T00:00:00Z");

  test.each([
    ["2026-03-14", "2026-03-14"],
    ["14/03/2026", "2026-03-14"],
    ["14-03-2026", "2026-03-14"],
    ["14.03.2026", "2026-03-14"],
  ])("parses %s", (input, expected) => {
    expect(parseReportDate(input, fallback).toISOString().slice(0, 10)).toBe(expected);
  });

  test("falls back for blank, garbage and impossible dates", () => {
    expect(parseReportDate("", fallback)).toBe(fallback);
    expect(parseReportDate(null, fallback)).toBe(fallback);
    expect(parseReportDate("last tuesday", fallback)).toBe(fallback);
    expect(parseReportDate("31/02/2026", fallback)).toBe(fallback);
  });

  test("a date in the future falls back", () => {
    expect(parseReportDate("01/01/2999", fallback)).toBe(fallback);
  });
});

describe("mapping table", () => {
  const { MAPPINGS, normalizeUnit } = require("../utils/ocrLabMapping");
  const { REFERENCE_RANGES } = require("../data/referenceRanges");

  test.each(Object.entries(MAPPINGS))("%s targets a registry test in the registry unit", (_ocrCode, mapping) => {
    const registered = REFERENCE_RANGES.filter((range) => range.testCode === mapping.code);
    expect(registered.length).toBeGreaterThan(0);
    expect(registered[0].unit).toBe(mapping.unit);
  });

  test.each(Object.entries(MAPPINGS))("%s accepts its own registry unit unchanged", (_ocrCode, mapping) => {
    expect(mapping.factors[normalizeUnit(mapping.unit)]).toBe(1);
  });
});
