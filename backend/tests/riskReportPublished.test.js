const { buildConditions, topCategory } = require("../utils/riskReport");

const mlOk = (condition, probability) => ({ condition, status: "ok", probability, prevalence: 0.35, drivers: [], imputed: [] });
const guideline = (category, status = "Status") => ({ status, category, detail: "detail", basis: "test" });
const score = (id, level, over = {}) => ({ id, name: id.toUpperCase(), status: "ok", value: 70, unit: "points", level, ...over });
const unavailable = (id, status) => ({ id, name: id.toUpperCase(), status, value: null, unit: "x", level: null });

const find = (conditions, key) => conditions.find((c) => c.key === key);

describe("published scores raising condition categories", () => {
  test("a high IDRS raises diabetes to medium, never to high", () => {
    const diabetes = find(buildConditions({ mlResults: [mlOk("diabetes", 0.1)], publishedScores: [score("idrs", "high")] }), "diabetes");
    expect(diabetes.category).toBe("medium");
    expect(diabetes.mlCategory).toBe("low");
    expect(diabetes.publishedScore).toMatchObject({ id: "idrs", category: "medium" });
    expect(diabetes.summary).toMatch(/IDRS: 70 points/);
  });

  test("a moderate or low IDRS changes nothing", () => {
    for (const level of ["medium", "low"]) {
      const diabetes = find(buildConditions({ mlResults: [mlOk("diabetes", 0.1)], publishedScores: [score("idrs", level)] }), "diabetes");
      expect(diabetes.category).toBe("low");
      expect(diabetes.publishedScore).toBeUndefined();
    }
  });

  test("a high IDRS does not lower a diabetes-range guideline", () => {
    const diabetes = find(buildConditions({ guidelines: { glycaemia: guideline("high") }, publishedScores: [score("idrs", "high")] }), "diabetes");
    expect(diabetes.category).toBe("high");
  });

  test("KFRE 5-year risk of 5% or more raises kidney to medium, 15% or more to high", () => {
    const medium = find(buildConditions({ guidelines: { kidney: guideline("low") }, publishedScores: [score("kfre", "medium")] }), "kidney");
    const high = find(buildConditions({ guidelines: { kidney: guideline("low") }, publishedScores: [score("kfre", "high")] }), "kidney");
    expect(medium.category).toBe("medium");
    expect(high.category).toBe("high");
    expect(high.publishedScore).toMatchObject({ id: "kfre", category: "high" });
  });

  test("a low KFRE never lowers a kidney category", () => {
    const kidney = find(buildConditions({ guidelines: { kidney: guideline("high") }, publishedScores: [score("kfre", "low")] }), "kidney");
    expect(kidney.category).toBe("high");
  });

  test("insufficient or not-applicable scores keep an unassessable condition unknown, never low", () => {
    const scores = [unavailable("idrs", "insufficient_data"), unavailable("kfre", "not_applicable")];
    const conditions = buildConditions({ mlResults: [{ condition: "diabetes", status: "insufficient_data", message: "m" }, { condition: "kidney", status: "insufficient_data", message: "m" }], publishedScores: scores });
    expect(find(conditions, "diabetes").category).toBe("unknown");
    expect(find(conditions, "kidney").category).toBe("unknown");
    expect(topCategory(conditions)).toBe("unknown");
  });

  test("a low published score cannot turn an unknown condition into low", () => {
    const conditions = buildConditions({
      mlResults: [{ condition: "diabetes", status: "insufficient_data", message: "m" }],
      publishedScores: [score("idrs", "low")],
    });
    expect(find(conditions, "diabetes").category).toBe("unknown");
  });

  test("a high IDRS lifts an otherwise unknown diabetes card to medium and says why", () => {
    const conditions = buildConditions({
      mlResults: [{ condition: "diabetes", status: "insufficient_data", message: "Needs glucose" }],
      publishedScores: [score("idrs", "high")],
    });
    const diabetes = find(conditions, "diabetes");
    expect(diabetes.category).toBe("medium");
    expect(diabetes.probability).toBeNull();
    expect(diabetes.summary).toMatch(/IDRS/);
  });

  test("scores that map to no condition (PCE) change nothing", () => {
    const base = buildConditions({ mlResults: [mlOk("heart", 0.1)] });
    const withPce = buildConditions({ mlResults: [mlOk("heart", 0.1)], publishedScores: [score("pce", "high")] });
    expect(withPce).toEqual(base);
  });

  test("without published scores the conditions are exactly as before", () => {
    const args = { mlResults: [mlOk("diabetes", 0.5)], guidelines: { glycaemia: guideline("medium") } };
    expect(buildConditions({ ...args, publishedScores: [] })).toEqual(buildConditions(args));
  });
});
