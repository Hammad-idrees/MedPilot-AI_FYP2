const { findTrends, TREND_RULES } = require("../utils/labTrends");
const { interpretLabs, unexplainedAbnormal } = require("../utils/labInterpretation");
const { REFERENCE_RANGES } = require("../data/referenceRanges");
const { RULES } = require("../data/labPatterns");

let seq = 0;
const at = (day) => new Date(Date.UTC(2026, 8, 1) + day * 86400000).toISOString();
const r = (testCode, value, day, flag = "NORMAL", extra = {}) => ({ id: (seq += 1), testCode, testName: testCode, value, unit: "u", flag, reportDate: at(day), ...extra });
const ids = (history) => findTrends(history).map((t) => t.id);

describe("trend rules", () => {
  test("every trend rule is complete and cited", () => {
    for (const rule of TREND_RULES) {
      expect(rule.title && rule.rationale && rule.basis && rule.test).toBeTruthy();
      expect(rule.suggestedTests.length).toBeGreaterThan(0);
      expect(["concern", "improving"]).toContain(rule.tone);
    }
  });

  test("a single value is never a trend", () => {
    expect(ids([r("PLT", 40, 0, "CRITICAL_LOW")])).toEqual([]);
  });

  test("platelets falling by a quarter in a week to below normal: urgent under 100", () => {
    const trends = findTrends([r("PLT", 210, 0), r("PLT", 160, 2), r("PLT", 95, 4, "LOW")]);
    expect(trends.map((t) => t.id)).toEqual(["falling-platelets"]);
    expect(trends[0]).toMatchObject({ urgency: "urgent", tone: "concern" });
    expect(trends[0].change.text).toBe("Platelets fell from 210 to 95 u over 4 days (-55%)");
    expect(trends[0].series.map((p) => p.value)).toEqual([210, 160, 95]);
  });

  test("a small fall, or one that stays normal, or one older than a week, is not flagged", () => {
    expect(ids([r("PLT", 300, 0), r("PLT", 200, 3)])).toEqual([]);
    expect(ids([r("PLT", 160, 0), r("PLT", 140, 2, "LOW")])).toEqual([]);
    expect(ids([r("PLT", 300, 0), r("PLT", 120, 20, "LOW")])).toEqual([]);
  });

  test("haematocrit rising 20% while platelets fall: possible plasma leakage", () => {
    const history = [r("HCT", 38, 0), r("HCT", 47, 3), r("PLT", 180, 0), r("PLT", 90, 3, "LOW")];
    expect(ids(history)).toEqual(expect.arrayContaining(["dengue-leak", "falling-platelets"]));
    expect(findTrends(history).find((t) => t.id === "dengue-leak").urgency).toBe("urgent");
  });

  test("creatinine: a rise of 0.3 within 48 hours or 1.5 times in a week is acute kidney injury", () => {
    expect(ids([r("CREAT", 0.9, 0), r("CREAT", 1.3, 1, "HIGH")])).toEqual(["rising-creatinine"]);
    expect(ids([r("CREAT", 0.8, 0), r("CREAT", 1.25, 6)])).toEqual(["rising-creatinine"]);
    expect(ids([r("CREAT", 1.0, 0), r("CREAT", 1.2, 6)])).toEqual([]);
  });

  test("haemoglobin falling 2 g/dL in a month; urgent under 8", () => {
    const t = findTrends([r("HB", 11.5, 0), r("HB", 7.8, 20, "LOW")]);
    expect(t.map((x) => [x.id, x.urgency])).toEqual([["falling-haemoglobin", "urgent"]]);
  });

  test("HbA1c over at least 2 months: worsening is a concern, improving is shown as good news", () => {
    expect(findTrends([r("HBA1C", 7.2, 0, "HIGH"), r("HBA1C", 8.1, 90, "HIGH")]).map((t) => [t.id, t.tone])).toEqual([["hba1c-worsening", "concern"]]);
    expect(findTrends([r("HBA1C", 9.0, 0, "HIGH"), r("HBA1C", 7.6, 100, "HIGH")]).map((t) => [t.id, t.tone])).toEqual([["hba1c-improving", "improving"]]);
    expect(ids([r("HBA1C", 7.0, 0, "HIGH"), r("HBA1C", 8.0, 20, "HIGH")])).toEqual([]);
  });

  test("results arriving in any order give the same trend", () => {
    const a = findTrends([r("PLT", 95, 4, "LOW"), r("PLT", 210, 0)]);
    expect(a.map((t) => t.id)).toEqual(["falling-platelets"]);
  });
});

describe("abnormal results no rule explains", () => {
  test("are listed, critical first, and those a pattern or trend explains are left out", () => {
    const latest = [r("HB", 9, 0, "LOW"), r("MCV", 70, 0, "LOW"), r("GGT", 120, 0, "HIGH"), r("K", 6.8, 0, "CRITICAL_HIGH"), r("PLT", 95, 0, "LOW")];
    const patterns = interpretLabs(latest, { now: new Date(at(1)) });
    const trends = [{ testCode: "PLT" }];
    const other = unexplainedAbnormal(latest, { patterns, trends, now: new Date(at(1)) });
    // HB and MCV are explained by microcytic anaemia, K by hyperkalaemia, PLT by its trend
    expect(other.map((x) => x.testCode)).toEqual(["GGT"]);
  });

  test("normal results and results without a range are never listed", () => {
    expect(unexplainedAbnormal([r("HB", 14, 0), r("HB2", 5, 0, "NO_REFERENCE")])).toEqual([]);
  });
});

describe("the extended test list", () => {
  test("covers the tests the OCR service reads, with one range per test and sex", () => {
    const codes = new Set(REFERENCE_RANGES.map((x) => x.testCode));
    for (const code of ["FERR", "B12", "VITD", "MG", "PHOS", "HCO3", "GGT", "DBIL", "FT4", "PT", "APTT", "CK", "LIPASE", "UACR"]) expect(codes).toContain(code);
    const keys = REFERENCE_RANGES.map((x) => `${x.testCode}|${x.sex ?? "any"}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  const fired = (results) => interpretLabs(results, { now: new Date(at(1)) }).map((p) => [p.id, p.urgency]);
  const withRef = (code, value, flag, refHigh) => r(code, value, 0, flag, { refHigh });

  test("new patterns fire on the new tests", () => {
    expect(fired([r("FERR", 6, 0, "LOW"), r("HB", 10, 0, "LOW")])).toContainEqual(["low-ferritin", "soon"]);
    expect(fired([r("VITD", 12, 0, "LOW")])).toEqual([["low-vitamin-d", "routine"]]);
    expect(fired([withRef("LIPASE", 400, "HIGH", 60)])).toEqual([["raised-pancreatic-enzymes", "urgent"]]);
    expect(fired([withRef("CK", 2000, "HIGH", 308)])).toEqual([["raised-ck", "urgent"]]);
    expect(fired([r("MG", 1.1, 0, "LOW")])).toEqual([["low-magnesium", "urgent"]]);
  });

  test("rule ids stay unique", () => {
    expect(new Set(RULES.map((x) => x.id)).size).toBe(RULES.length);
  });
});
