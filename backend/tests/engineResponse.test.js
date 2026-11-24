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

  test("keeps the population cross-check when the main model has too little data", () => {
    const crossCheck = { status: "ok", label: "Diabetes (US population model, no glucose)", probability: 0.2, prevalence: 0.18, model: { rows: 21806 } };
    const insufficient = { condition: "diabetes", status: "insufficient_data", message: "Needs glucose", missing: ["glucose"], model: {}, crossCheck };
    const { results } = sanitizeEngineResponse({ results: [insufficient] });
    expect(results[0]).toMatchObject({ status: "insufficient_data", crossCheck: { status: "ok", probability: 0.2 } });
  });

  test("an insufficient-data result without a valid cross-check has none", () => {
    for (const crossCheck of [undefined, null, "x", { status: "ok", probability: 4, prevalence: 0.1 }]) {
      const { results } = sanitizeEngineResponse({ results: [{ condition: "kidney", status: "insufficient_data", message: "m", missing: [], model: {}, crossCheck }] });
      expect(results[0].crossCheck).toBeNull();
    }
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

describe("sanitizeEngineResponse: interval, estimated inputs and cross-check", () => {
  const withExtras = (extra = {}) =>
    okResult({
      probabilityInterval: { low: 0.3, high: 0.5, level: 0.8 },
      imputedInputs: [{ feature: "bmi", label: "BMI", estimate: 28.4 }],
      imputationRange: { low: 0.2, high: 0.6, level: 0.8, donors: 30 },
      crossCheck: {
        status: "ok",
        label: "Diabetes (US population model, no glucose)",
        probability: 0.2,
        probabilityInterval: { low: 0.15, high: 0.27, level: 0.8 },
        prevalence: 0.18,
        imputedInputs: [],
        imputationRange: null,
        drivers: [{ feature: "bmi", label: "BMI", value: 31, contribution: 0.4, direction: "increases" }],
        model: { type: "gradient_boosting", trainedOn: "NHANES", rows: 21806, cvAuc: 0.81, caveat: "c", driversComparedWith: "d" },
      },
      ...extra,
    });
  const first = (data) => sanitizeEngineResponse({ modelVersion: "v", results: [data] }).results[0];

  test("keeps a valid interval, estimated inputs, range and cross-check", () => {
    const result = first(withExtras());
    expect(result.probabilityInterval).toEqual({ low: 0.3, high: 0.5, level: 0.8 });
    expect(result.imputedInputs).toEqual([{ feature: "bmi", label: "BMI", estimate: 28.4 }]);
    expect(result.imputationRange).toEqual({ low: 0.2, high: 0.6, level: 0.8, donors: 30 });
    expect(result.crossCheck).toMatchObject({ status: "ok", probability: 0.2, probabilityInterval: { low: 0.15, high: 0.27 } });
  });

  test("an older engine without the new fields still works and gives nulls and empty lists", () => {
    const result = first(okResult());
    expect(result).toMatchObject({ probabilityInterval: null, imputedInputs: [], imputationRange: null, crossCheck: null });
    expect(result.model.calibration).toBeNull();
    expect(result.model.externalValidation).toEqual([]);
  });

  test.each([
    ["low above high", { low: 0.6, high: 0.3, level: 0.8 }],
    ["outside 0..1", { low: -0.1, high: 0.5, level: 0.8 }],
    ["not containing the estimate", { low: 0.5, high: 0.6, level: 0.8 }],
    ["string bounds", { low: "0.3", high: "0.5", level: 0.8 }],
    ["NaN bound", { low: NaN, high: 0.5, level: 0.8 }],
    ["not an object", "0.3-0.5"],
  ])("drops an interval that is %s but keeps the score", (_label, interval) => {
    const result = first(withExtras({ probabilityInterval: interval }));
    expect(result.probabilityInterval).toBeNull();
    expect(result.probability).toBe(0.4);
  });

  test("an out-of-range level becomes null instead of being trusted", () => {
    expect(first(withExtras({ probabilityInterval: { low: 0.3, high: 0.5, level: 4 } })).probabilityInterval.level).toBeNull();
  });

  test("malformed estimated inputs are dropped and the list is bounded", () => {
    const imputedInputs = [...Array.from({ length: 30 }, (_, i) => ({ feature: `f${i}`, label: `L${i}`, estimate: i })), { label: 5 }, null];
    expect(first(withExtras({ imputedInputs })).imputedInputs).toHaveLength(12);
    expect(first(withExtras({ imputedInputs: [{ label: "X", estimate: "abc" }] })).imputedInputs).toEqual([{ feature: "X", label: "X", estimate: null }]);
  });

  test("a malformed cross-check is dropped without losing the main result", () => {
    for (const crossCheck of [{ status: "ok", probability: 4, prevalence: 0.1 }, { status: "weird" }, "x", 5, [], null]) {
      const result = first(withExtras({ crossCheck }));
      expect(result.crossCheck).toBeNull();
      expect(result.probability).toBe(0.4);
    }
  });

  test("a cross-check that could not be scored keeps its message", () => {
    const result = first(withExtras({ crossCheck: { status: "insufficient_data", label: "L", message: "Needs 2 measurements" } }));
    expect(result.crossCheck).toMatchObject({ status: "insufficient_data", message: "Needs 2 measurements" });
  });

  test("a cross-check never carries unlisted fields or its own cross-check", () => {
    const result = first(withExtras({ crossCheck: { ...withExtras().crossCheck, secret: "x", crossCheck: { status: "ok" } } }));
    expect(result.crossCheck.secret).toBeUndefined();
    expect(result.crossCheck.crossCheck).toBeUndefined();
  });

  test("calibration and external-validation lines are kept, bounded and cleaned", () => {
    const model = {
      type: "t",
      calibration: { calibrationSlope: 0.9, calibrationIntercept: 0.01, brier: 0.15, maxBinGap: 0.04, extra: 1 },
      externalValidation: [
        { test: "Pima model on NHANES", result: "AUROC 0.87", caveats: ["US data", 5] },
        { test: "", result: "dropped" },
        ...Array.from({ length: 20 }, (_, i) => ({ test: `t${i}`, result: "r".repeat(2000) })),
      ],
    };
    const result = first(withExtras({ model }));
    expect(result.model.calibration).toEqual({ calibrationSlope: 0.9, calibrationIntercept: 0.01, brier: 0.15, maxBinGap: 0.04 });
    expect(result.model.externalValidation.length).toBeLessThanOrEqual(12);
    expect(result.model.externalValidation[0]).toEqual({ test: "Pima model on NHANES", result: "AUROC 0.87", caveats: ["US data"] });
    expect(result.model.externalValidation[1].result).toHaveLength(600);
  });
});

describe("sanitizeCards", () => {
  test("keeps the cross-check and validation fields of a card as they are", () => {
    const cards = sanitizeCards({ diabetes: { rows: 768, reliability: { after: { brier: 0.15 } }, crossCheck: { rows: 21806 }, externalValidationSummary: [{ test: "t", result: "r" }] } });
    expect(cards.diabetes.crossCheck.rows).toBe(21806);
    expect(cards.diabetes.reliability.after.brier).toBe(0.15);
  });

  test("keeps known conditions only", () => {
    const cards = sanitizeCards({ diabetes: { rows: 768 }, heart: { rows: 270 }, cancer: { rows: 1 }, hack: "x" });
    expect(Object.keys(cards)).toEqual(["diabetes", "heart"]);
  });

  test.each([null, "x", [], 5])("rejects %j", (value) => {
    expect(sanitizeCards(value)).toBeNull();
  });
});
