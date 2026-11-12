const {
  FLAGS,
  ageInYears,
  selectRange,
  flagResult,
  summarizeFlags,
} = require("../utils/labFlagging");
const { REFERENCE_RANGES } = require("../data/referenceRanges");

const rangesFor = (code) => REFERENCE_RANGES.filter((r) => r.testCode === code);

describe("ageInYears", () => {
  test("counts a birthday that has not happened yet this year", () => {
    expect(ageInYears("2000-06-15", new Date("2026-06-14"))).toBe(25);
    expect(ageInYears("2000-06-15", new Date("2026-06-15"))).toBe(26);
  });
});

describe("selectRange", () => {
  test("uses the sex-specific row for males and females", () => {
    const male = selectRange(rangesFor("HB"), { gender: "MALE", ageYears: 40 });
    const female = selectRange(rangesFor("HB"), { gender: "FEMALE", ageYears: 40 });
    expect([male.low, female.low]).toEqual([13.5, 12.0]);
  });

  test("prefers a sex-neutral row over a sex-specific one", () => {
    const range = selectRange(rangesFor("WBC"), { gender: "FEMALE", ageYears: 40 });
    expect(range.sex).toBeNull();
  });

  test("merges sex-specific rows to their widest span for OTHER", () => {
    const range = selectRange(rangesFor("HB"), { gender: "OTHER", ageYears: 40 });
    expect(range).toMatchObject({ low: 12.0, high: 17.5 });
  });

  test("keeps a bound open when one sex has no bound for it", () => {
    const range = selectRange(rangesFor("HDL"), { gender: "OTHER", ageYears: 40 });
    expect(range.low).toBe(40);
    expect(range.high).toBeNull();
  });

  test("returns null for a child, so the result is not mis-flagged", () => {
    expect(selectRange(rangesFor("HB"), { gender: "MALE", ageYears: 9 })).toBeNull();
  });
});

describe("flagResult", () => {
  const hbMale = selectRange(rangesFor("HB"), { gender: "MALE", ageYears: 40 });

  test.each([
    [15, FLAGS.NORMAL],
    [13.5, FLAGS.NORMAL],
    [17.5, FLAGS.NORMAL],
    [12, FLAGS.LOW],
    [19, FLAGS.HIGH],
    [6.9, FLAGS.CRITICAL_LOW],
    [7, FLAGS.LOW],
    [20.5, FLAGS.CRITICAL_HIGH],
  ])("haemoglobin %p is %s", (value, expected) => {
    expect(flagResult(value, hbMale)).toBe(expected);
  });

  test("returns NO_REFERENCE without a range or a finite value", () => {
    expect(flagResult(5, null)).toBe(FLAGS.NO_REFERENCE);
    expect(flagResult(NaN, hbMale)).toBe(FLAGS.NO_REFERENCE);
    expect(flagResult(5, { low: null, high: null })).toBe(FLAGS.NO_REFERENCE);
  });

  test("handles one-sided ranges", () => {
    const ldl = selectRange(rangesFor("LDL"), { gender: "MALE", ageYears: 50 });
    expect(flagResult(80, ldl)).toBe(FLAGS.NORMAL);
    expect(flagResult(160, ldl)).toBe(FLAGS.HIGH);
  });

  test("flags critical potassium", () => {
    const k = selectRange(rangesFor("K"), { gender: "FEMALE", ageYears: 30 });
    expect(flagResult(7.1, k)).toBe(FLAGS.CRITICAL_HIGH);
    expect(flagResult(2.0, k)).toBe(FLAGS.CRITICAL_LOW);
  });
});

describe("summarizeFlags", () => {
  test("counts abnormal, critical and unreferenced results", () => {
    const summary = summarizeFlags([
      { flag: FLAGS.NORMAL },
      { flag: FLAGS.HIGH },
      { flag: FLAGS.CRITICAL_LOW },
      { flag: FLAGS.NO_REFERENCE },
    ]);
    expect(summary).toEqual({ abnormalCount: 2, criticalCount: 1, noReferenceCount: 1 });
  });
});

describe("reference data", () => {
  test("every range has sane bounds", () => {
    REFERENCE_RANGES.forEach((r) => {
      if (r.low != null && r.high != null) expect(r.low).toBeLessThan(r.high);
      if (r.criticalLow != null && r.low != null) expect(r.criticalLow).toBeLessThan(r.low);
      if (r.criticalHigh != null && r.high != null) expect(r.criticalHigh).toBeGreaterThan(r.high);
    });
  });

  test("testCode + sex + ageMin is unique, matching the DB constraint", () => {
    const keys = REFERENCE_RANGES.map((r) => `${r.testCode}|${r.sex}|${r.ageMinYears}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
