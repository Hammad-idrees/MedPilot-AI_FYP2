const { sanitizeCards, sanitizeEngineResponse } = require("../utils/engineResponse");

const okResult = (overrides = {}) => ({
  condition: "diabetes",
  status: "ok",
  probability: 0.4,
  prevalence: 0.35,
  drivers: [{ feature: "glucose", label: "Glucose", value: 150, contribution: 1.1, direction: "increases" }],
  imputed: ["BMI"],
  outOfRange: [{ feature: "Age", value: 99, trainingRange: [25, 75] }],
  applicabilityNotes: ["Trained only on women"],
  model: { type: "gradient_boosting", trainedOn: "Pima", rows: 768, cvAuc: 0.83, caveat: "caveat", driversComparedWith: "a typical healthy patient" },
  ...overrides,
});

describe("sanitizeEngineResponse", () => {
  test("keeps a well-formed response", () => {
    const clean = sanitizeEngineResponse({ modelVersion: "2026-10-01", results: [okResult()] });
    expect(clean.modelVersion).toBe("2026-10-01");
    expect(clean.results[0]).toMatchObject({ condition: "diabetes", probability: 0.4, imputed: ["BMI"] });
    expect(clean.results[0].applicabilityNotes).toEqual(["Trained only on women"]);
  });

  test.each([null, undefined, "x", 5, [], {}, { results: null }, { results: "no" }, { results: [null] }, { results: Array(11).fill(okResult()) }])("rejects %j", (data) => {
    expect(sanitizeEngineResponse(data)).toBeNull();
  });

  test.each([
    ["probability above 1", { probability: 1.5 }],
    ["negative probability", { probability: -0.1 }],
    ["NaN probability", { probability: NaN }],
    ["string probability", { probability: "0.5" }],
    ["missing prevalence", { prevalence: undefined }],
    ["unknown status", { status: "weird" }],
    ["unknown condition", { condition: "cancer" }],
  ])("drops a result with %s", (_label, change) => {
    const clean = sanitizeEngineResponse({ modelVersion: "v", results: [okResult(), okResult(change)] });
    expect(clean === null || clean.results.length === 1).toBe(true);
  });

  test("keeps only whitelisted fields and cuts long strings", () => {
    const { results } = sanitizeEngineResponse({ results: [okResult({ extra: "x", model: { type: "t".repeat(500), caveat: "c".repeat(5000), junk: 1 } })] });
    expect(results[0].extra).toBeUndefined();
    expect(results[0].model.junk).toBeUndefined();
    expect(results[0].model.type.length).toBe(40);
    expect(results[0].model.caveat.length).toBe(800);
  });

  test("drops malformed drivers and caps how many are kept", () => {
    const drivers = [
      ...Array.from({ length: 20 }, (_, i) => ({ feature: `f${i}`, label: `L${i}`, value: 1, contribution: 1, direction: "increases" })),
      { label: "x", contribution: Infinity, direction: "increases" },
      { label: "x", contribution: 1, direction: "sideways" },
      null,
    ];
    const { results } = sanitizeEngineResponse({ results: [okResult({ drivers })] });
    expect(results[0].drivers).toHaveLength(8);
  });

  test("non-numeric driver values become null and malformed out-of-range entries are removed", () => {
    const { results } = sanitizeEngineResponse({
      results: [okResult({ drivers: [{ label: "L", value: "abc", contribution: 1, direction: "increases" }], outOfRange: [{ feature: "A", value: 1, trainingRange: [1] }, null] })],
    });
    expect(results[0].drivers[0].value).toBeNull();
    expect(results[0].outOfRange).toEqual([]);
  });

  test("an insufficient-data result keeps its message", () => {
    const { results } = sanitizeEngineResponse({ results: [{ condition: "kidney", status: "insufficient_data", message: "Needs 4 measurements", missing: ["Blood urea", 5] }] });
    expect(results[0]).toMatchObject({ status: "insufficient_data", message: "Needs 4 measurements", missing: ["Blood urea"] });
  });

  test("a missing version becomes 'unknown'", () => {
    expect(sanitizeEngineResponse({ results: [okResult()] }).modelVersion).toBe("unknown");
  });
});

describe("sanitizeCards", () => {
  test("keeps known conditions only", () => {
    const cards = sanitizeCards({ diabetes: { rows: 768 }, heart: { rows: 270 }, cancer: { rows: 1 }, hack: "x" });
    expect(Object.keys(cards)).toEqual(["diabetes", "heart"]);
  });

  test.each([null, "x", [], 5])("rejects %j", (value) => {
    expect(sanitizeCards(value)).toBeNull();
  });
});
