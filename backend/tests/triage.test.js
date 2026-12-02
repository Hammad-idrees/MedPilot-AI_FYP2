const { triageScore, SCORING } = require("../utils/triage");

const gap = (ruleId, status, weight, label = ruleId) => ({ ruleId, status, weight, label, why: `${label} why` });
const trend = (key, adverse, triageWeight, label = key) => ({ key, label, trend: "falling", adverse, triageWeight, statement: `${label} statement` });

describe("triageScore", () => {
  test("a never-assessed patient with nothing else scores a small amount, not zero", () => {
    expect(triageScore({ topCategory: null, gaps: [], measures: [] })).toEqual({
      score: 5,
      components: [{ key: "risk", label: "Never assessed, so risk is unknown (not counted as low)", points: 5 }],
    });
  });

  test.each([
    ["high", 40],
    ["medium", 20],
    ["low", 0],
    ["unknown", 5],
  ])("risk category %s adds %s points", (category, points) => {
    expect(triageScore({ topCategory: category, gaps: [], measures: [] }).score).toBe(points);
  });

  test("overdue gaps count their full weight, due soon a quarter, unknown and ok nothing", () => {
    const { score, components } = triageScore({
      topCategory: "low",
      gaps: [gap("a", "overdue", 10), gap("b", "due_soon", 8), gap("c", "unknown", 12), gap("d", "ok", 5)],
      measures: [],
    });
    expect(components.map((c) => [c.key, c.points])).toEqual([["risk", 0], ["gap:a", 10], ["gap:b", 2]]);
    expect(score).toBe(12);
  });

  test("only clearly adverse trends add their weight", () => {
    const { components, score } = triageScore({
      topCategory: "low",
      gaps: [],
      measures: [trend("egfr", true, 15, "eGFR"), trend("hba1c", false, 12, "HbA1c")],
    });
    expect(components.map((c) => c.key)).toEqual(["risk", "trend:egfr"]);
    expect(components[1]).toMatchObject({ points: 15, label: "eGFR falling", detail: "eGFR statement" });
    expect(score).toBe(15);
  });

  test("the score is exactly the sum of its components, which carry their reasons", () => {
    const result = triageScore({
      topCategory: "high",
      gaps: [gap("a", "overdue", 10, "HbA1c"), gap("b", "due_soon", 5, "Lipids")],
      measures: [trend("egfr", true, 15, "eGFR")],
    });
    expect(result.score).toBe(66.3);
    expect(result.score).toBeCloseTo(result.components.reduce((sum, c) => sum + c.points, 0), 5);
    expect(result.components.find((c) => c.key === "gap:a").detail).toBe("HbA1c why");
  });

  test("a high-risk patient outranks one with a few overdue checks, and the weights are published", () => {
    const high = triageScore({ topCategory: "high", gaps: [], measures: [] }).score;
    const gappy = triageScore({ topCategory: "low", gaps: [gap("a", "overdue", 10), gap("b", "overdue", 8), gap("c", "overdue", 8)], measures: [] }).score;
    expect(high).toBeGreaterThan(gappy);
    expect(SCORING.riskPoints.high).toBe(40);
  });
});
