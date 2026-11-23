const { buildConditions, topCategory, probabilityCategory, MEDIUM_FROM, HIGH_FROM } = require("../utils/riskReport");
const { INTERVENTIONS } = require("../data/interventions");

const mlOk = (condition, probability, extra = {}) => ({
  condition,
  status: "ok",
  probability,
  prevalence: 0.35,
  drivers: [{ label: "Glucose", direction: "increases", contribution: 1.2 }],
  imputed: [],
  ...extra,
});
const guideline = (category, status = "Status") => ({ status, category, detail: "detail", basis: "test" });

describe("score bands", () => {
  test.each([
    [0, "low"],
    [MEDIUM_FROM - 0.001, "low"],
    [MEDIUM_FROM, "medium"],
    [HIGH_FROM - 0.001, "medium"],
    [HIGH_FROM, "high"],
    [1, "high"],
  ])("%p is %s", (probability, category) => {
    expect(probabilityCategory(probability)).toBe(category);
  });
});

describe("buildConditions", () => {
  test("a model-only condition is categorised from its score", () => {
    const [heart] = buildConditions({ mlResults: [mlOk("heart", 0.72)] });
    expect(heart).toMatchObject({ key: "heart", category: "high", probability: 0.72, guideline: null });
    expect(heart.interventions).toEqual(INTERVENTIONS.heart.high);
  });

  test("a guideline-only condition has no probability", () => {
    const [bp] = buildConditions({ guidelines: { bloodPressure: guideline("medium", "Stage 1 hypertension range") } });
    expect(bp).toMatchObject({ key: "hypertension", category: "medium", probability: null, ml: null });
  });

  test("the more severe of score and guideline is shown, so a low score cannot hide a guideline result", () => {
    const [diabetes] = buildConditions({ mlResults: [mlOk("diabetes", 0.1)], guidelines: { glycaemia: guideline("high", "Diabetes range") } });
    expect(diabetes.category).toBe("high");
    expect(diabetes.probability).toBe(0.1);
  });

  test("a high score is not lowered by a normal guideline status", () => {
    const [kidney] = buildConditions({ mlResults: [mlOk("kidney", 0.9)], guidelines: { kidney: guideline("low") } });
    expect(kidney.category).toBe("high");
  });

  test("insufficient model data falls back to the guideline, or to unknown", () => {
    const insufficient = { condition: "kidney", status: "insufficient_data", message: "Needs at least 4 of 10 inputs" };
    const [withGuideline] = buildConditions({ mlResults: [insufficient], guidelines: { kidney: guideline("medium") } });
    expect(withGuideline.category).toBe("medium");

    const [alone] = buildConditions({ mlResults: [insufficient] });
    expect(alone).toMatchObject({ category: "unknown", interventions: [] });
    expect(alone.summary).toMatch(/Needs at least 4/);
  });

  test("conditions with no data at all are omitted", () => {
    expect(buildConditions({})).toEqual([]);
    expect(buildConditions({ mlResults: [], guidelines: { lipids: null, bloodPressure: null } })).toEqual([]);
  });

  test("the summary gives the score, the training prevalence and the main driver", () => {
    const [diabetes] = buildConditions({ mlResults: [mlOk("diabetes", 0.71)] });
    expect(diabetes.summary).toContain("71%");
    expect(diabetes.summary).toContain("35% of the training patients");
    expect(diabetes.summary).toContain("glucose raises it");
  });

  test("the summary states the plausible range and which inputs were estimated, and never changes the category", () => {
    const withBand = mlOk("diabetes", 0.34, {
      probabilityInterval: { low: 0.27, high: 0.42, level: 0.8 },
      imputedInputs: [{ feature: "bmi", label: "BMI", estimate: 28 }],
    });
    const [a] = buildConditions({ mlResults: [withBand] });
    const [b] = buildConditions({ mlResults: [mlOk("diabetes", 0.34)] });
    expect(a.summary).toContain("Model score 34% (plausible range 27% to 42%, model uncertainty only)");
    expect(a.summary).toContain("bmi not measured, so estimated");
    expect(b.summary).not.toContain("plausible range");
    expect(a.category).toBe(b.category);
    expect(a.probability).toBe(b.probability);
  });

  test("a wide interval or a cross-check can never lower the category", () => {
    const [high] = buildConditions({
      mlResults: [mlOk("diabetes", 0.8, { probabilityInterval: { low: 0.05, high: 0.85, level: 0.8 }, crossCheck: { status: "ok", probability: 0.01, prevalence: 0.1 } })],
    });
    expect(high.category).toBe("high");
    expect(high.ml.crossCheck.probability).toBe(0.01);
  });

  test("the model's own band is kept apart from the merged category", () => {
    const [diabetes] = buildConditions({ mlResults: [mlOk("diabetes", 0.05)], guidelines: { glycaemia: guideline("high") } });
    expect(diabetes.category).toBe("high");
    expect(diabetes.mlCategory).toBe("low");
    const [bp] = buildConditions({ guidelines: { bloodPressure: guideline("medium") } });
    expect(bp.mlCategory).toBeNull();
  });

  test("when the model service is unavailable, model-only conditions stay visible as unknown with the reason", () => {
    const conditions = buildConditions({
      mlResults: [],
      mlUnavailableReason: "The risk engine is unreachable",
      guidelines: { bloodPressure: guideline("high") },
    });
    const byKey = Object.fromEntries(conditions.map((c) => [c.key, c]));
    expect(Object.keys(byKey)).toEqual(["diabetes", "heart", "kidney", "hypertension"]);
    expect(byKey.heart).toMatchObject({ category: "unknown", interventions: [] });
    expect(byKey.heart.ml).toMatchObject({ status: "unavailable", message: "The risk engine is unreachable" });
    expect(byKey.heart.summary).toContain("The risk engine is unreachable");
    expect(byKey.hypertension.category).toBe("high");
  });

  test("a guideline result is kept when the model is unavailable", () => {
    const [diabetes] = buildConditions({ mlUnavailableReason: "down", guidelines: { glycaemia: guideline("high", "Diabetes range") } });
    expect(diabetes).toMatchObject({ key: "diabetes", category: "high", probability: null });
  });

  test("extreme scores are never reported as certain", () => {
    const [high] = buildConditions({ mlResults: [mlOk("kidney", 1)] });
    const [low] = buildConditions({ mlResults: [mlOk("diabetes", 0.001)] });
    expect(high.summary).toContain("Model score >99%");
    expect(low.summary).toContain("Model score <1%");
  });

  test("conditions keep a stable display order", () => {
    const all = buildConditions({
      mlResults: [mlOk("kidney", 0.2), mlOk("heart", 0.2), mlOk("diabetes", 0.2)],
      guidelines: { lipids: guideline("low"), bloodPressure: guideline("low") },
    });
    expect(all.map((c) => c.key)).toEqual(["diabetes", "heart", "kidney", "hypertension", "dyslipidaemia"]);
  });

  test("every condition has advice for every category", () => {
    Object.values(INTERVENTIONS).forEach((byCategory) => {
      ["low", "medium", "high"].forEach((category) => expect(byCategory[category].length).toBeGreaterThan(0));
    });
  });
});

describe("topCategory", () => {
  const condition = (category) => ({ category });

  test("is the most severe known category", () => {
    expect(topCategory([condition("low"), condition("high"), condition("medium")])).toBe("high");
    expect(topCategory([condition("low"), condition("medium")])).toBe("medium");
  });

  test("ignores unknown conditions but is unknown when nothing is known", () => {
    expect(topCategory([condition("unknown"), condition("low")])).toBe("low");
    expect(topCategory([condition("unknown")])).toBe("unknown");
    expect(topCategory([])).toBe("unknown");
  });
});
