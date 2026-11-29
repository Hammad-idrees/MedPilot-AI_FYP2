const { buildConditions, probabilityCategory } = require("../utils/riskReport");
const { adjustResult, applyRecalibrations, isUsableAdjustment } = require("../utils/riskAdjustment");
const { DEFAULT_BANDS } = require("../utils/riskThresholds");

const mlOk = (condition, probability, extra = {}) => ({ condition, status: "ok", probability, prevalence: 0.3, drivers: [], imputed: [], ...extra });
const guideline = (category) => ({ status: "S", category, detail: "d", basis: "b" });
const bands = (diabetes) => ({ ...DEFAULT_BANDS, diabetes });
const diabetesOf = (conditions) => conditions.find((c) => c.key === "diabetes");

describe("clinic bands move the model category only", () => {
  test("a lower band raises a model-only category and the band used is recorded", () => {
    const [heart] = buildConditions({ mlResults: [mlOk("heart", 0.4)], bands: { ...DEFAULT_BANDS, heart: { mediumFrom: 0.2, highFrom: 0.4 } } });
    expect(heart.category).toBe("high");
    expect(heart.thresholds).toEqual({ mediumFrom: 0.2, highFrom: 0.4 });
    expect(buildConditions({ mlResults: [mlOk("heart", 0.4)] })[0].category).toBe("medium");
  });

  test("a higher band lowers a model-only category", () => {
    const [heart] = buildConditions({ mlResults: [mlOk("heart", 0.4)], bands: { ...DEFAULT_BANDS, heart: { mediumFrom: 0.5, highFrom: 0.9 } } });
    expect(heart.category).toBe("low");
  });

  test.each([
    ["medium", { mediumFrom: 0.5, highFrom: 0.9 }],
    ["high", { mediumFrom: 0.5, highFrom: 0.9 }],
    ["high", { mediumFrom: 0.1, highFrom: 0.3 }],
  ])("a %s guideline result is never lowered by band %j", (guidelineCategory, band) => {
    const conditions = buildConditions({ mlResults: [mlOk("diabetes", 0.05)], guidelines: { glycaemia: guideline(guidelineCategory) }, bands: bands(band) });
    expect(diabetesOf(conditions).category).toBe(guidelineCategory);
    expect(diabetesOf(conditions).mlCategory).toBe("low");
  });

  test("a published-score raise is untouched by a high band", () => {
    const publishedScores = [{ id: "kfre", name: "KFRE", status: "ok", level: "high", value: 20, unit: "%" }];
    const [kidney] = buildConditions({ mlResults: [mlOk("kidney", 0.05)], publishedScores, bands: { ...DEFAULT_BANDS, kidney: { mediumFrom: 0.5, highFrom: 0.9 } } });
    expect(kidney.category).toBe("high");
  });

  test("bands for one condition do not move another", () => {
    const conditions = buildConditions({ mlResults: [mlOk("diabetes", 0.4), mlOk("kidney", 0.4)], bands: bands({ mediumFrom: 0.1, highFrom: 0.3 }) });
    expect(diabetesOf(conditions).category).toBe("high");
    expect(conditions.find((c) => c.key === "kidney").category).toBe("medium");
  });

  test("probabilityCategory takes an optional band and defaults to 0.3 / 0.6", () => {
    expect(probabilityCategory(0.45, { mediumFrom: 0.5, highFrom: 0.9 })).toBe("low");
    expect(probabilityCategory(0.45)).toBe("medium");
  });
});

describe("local recalibration in the report", () => {
  const adjustment = { id: 7, kind: "intercept", intercept: -1, slope: 1 };

  test("keeps the raw probability, flags the condition and judges the band on the adjusted value", () => {
    const [adjusted] = applyRecalibrations([mlOk("diabetes", 0.7, { probabilityInterval: { low: 0.6, high: 0.8, level: 0.8 } })], { diabetes: adjustment });
    expect(adjusted.rawProbability).toBe(0.7);
    expect(adjusted.probability).toBeCloseTo(1 / (1 + Math.exp(-(Math.log(0.7 / 0.3) - 1))), 10);
    expect(adjusted.probabilityInterval.low).toBeLessThan(adjusted.probability);
    expect(adjusted.probabilityInterval.high).toBeGreaterThan(adjusted.probability);
    expect(adjusted.rawProbabilityInterval).toEqual({ low: 0.6, high: 0.8, level: 0.8 });

    const condition = diabetesOf(buildConditions({ mlResults: [adjusted] }));
    expect(condition.locallyAdjusted).toBe(true);
    expect(condition.rawProbability).toBe(0.7);
    expect(condition.recalibration).toMatchObject({ id: 7 });
    expect(condition.category).toBe("medium");
    expect(condition.summary).toMatch(/locally adjusted from the original 70%/);
  });

  test("only the matching condition is adjusted; not-ok results and guideline paths are untouched", () => {
    const results = [mlOk("diabetes", 0.5), mlOk("heart", 0.5), { condition: "kidney", status: "insufficient_data", message: "m" }];
    const out = applyRecalibrations(results, { diabetes: adjustment, kidney: adjustment });
    expect(out[0].locallyAdjusted).toBe(true);
    expect(out[1]).toBe(results[1]);
    expect(out[2]).toBe(results[2]);
    const conditions = buildConditions({ mlResults: out, guidelines: { glycaemia: guideline("high") } });
    expect(diabetesOf(conditions).category).toBe("high");
    expect(diabetesOf(conditions).guideline.category).toBe("high");
  });

  test("an unusable adjustment is ignored rather than applied", () => {
    const result = mlOk("diabetes", 0.5);
    for (const bad of [{ intercept: 0, slope: 0 }, { intercept: 0, slope: -1 }, { intercept: Number.NaN, slope: 1 }, { intercept: 50, slope: 1 }, null]) {
      expect(isUsableAdjustment(bad)).toBe(false);
      expect(adjustResult(result, bad)).toBe(result);
    }
  });

  test("does not mutate the engine result", () => {
    const result = mlOk("diabetes", 0.5);
    adjustResult(result, adjustment);
    expect(result.probability).toBe(0.5);
    expect(result.locallyAdjusted).toBeUndefined();
  });
});
