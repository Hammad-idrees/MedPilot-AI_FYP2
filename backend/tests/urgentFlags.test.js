const { cleanUrgentFlags } = require("../services/clinicalDecisionSupportService");

describe("cleanUrgentFlags", () => {
  test("keeps trimmed text and drops everything else", () => {
    expect(cleanUrgentFlags(["  Low oxygen  ", "", "   ", null, 5, { a: 1 }, ["x"], "Sepsis risk"])).toEqual(["Low oxygen", "Sepsis risk"]);
  });

  test("caps the length of each flag and the number of flags", () => {
    const flags = cleanUrgentFlags(Array.from({ length: 30 }, (_, i) => `${i} ${"x".repeat(400)}`));
    expect(flags).toHaveLength(20);
    expect(flags.every((f) => f.length === 300)).toBe(true);
  });

  test.each([[undefined], [null], ["text"], [{}], [42]])("returns an empty list for %p", (input) => {
    expect(cleanUrgentFlags(input)).toEqual([]);
  });
});
