const { GUIDELINES } = require("../data/treatmentGuidelines");
const { normaliseGuidelineContent, validateGuidelineContent, slugify } = require("../utils/guidelineValidation");

const good = () =>
  normaliseGuidelineContent({
    name: "Scabies (adult)",
    category: "Infection",
    aliases: ["Scabies"],
    summary: "Treat the patient and all close contacts at the same time.",
    nonDrug: ["Wash bedding and clothes in hot water"],
    regimens: [
      {
        label: "Oral option",
        line: "first",
        when: "When topical treatment is impractical.",
        drugs: [{ drugName: "Paracetamol", dose: "1 g", route: "Oral", frequency: "Four times daily", duration: "3 days", note: "" }],
        cautions: ["Itch can last 2-4 weeks after cure."],
      },
    ],
    monitoring: ["Itch and new lesions at 2 weeks"],
    redFlags: ["Crusted lesions: crusted scabies, specialist care."],
    followUp: { interval: "2 weeks", note: "" },
    sources: [{ name: "WHO fact sheet on scabies", year: 2023 }],
  });

describe("normalising guideline content", () => {
  test("fills the canonical shape, bounds it and keeps every guideline adult-only", () => {
    const c = normaliseGuidelineContent({ name: "  X  ", aliases: ["Foo", "", 7], appliesTo: { minAge: 2, sex: "ANY", notPregnant: "yes" }, regimens: [{ label: "A" }, { label: "A" }], junk: 1 });
    expect(c.name).toBe("X");
    expect(c.aliases).toEqual(["foo", "7"]);
    expect(c.appliesTo).toEqual({ minAge: 18 });
    expect(c.regimens.map((r) => r.id)).toEqual(["a", "a-2"]);
    expect(c.junk).toBeUndefined();
  });

  test("slugify makes a stable id", () => {
    expect(slugify("Enteric (Typhoid) Fever!")).toBe("enteric-typhoid-fever");
  });
});

describe("the automatic checks", () => {
  test("a complete guideline passes", () => {
    const result = validateGuidelineContent(good());
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
  });

  test("every curated guideline passes, so the library holds drafts to the same standard", () => {
    for (const g of GUIDELINES) {
      const result = validateGuidelineContent(normaliseGuidelineContent(g, { slug: g.id }));
      expect([g.id, result.errors]).toEqual([g.id, []]);
    }
  });

  test("missing parts and unreadable doses are errors that block publishing", () => {
    const c = good();
    c.sources = [];
    c.redFlags = [];
    c.regimens[0].drugs[0].dose = "one tablet";
    c.regimens[0].drugs[0].frequency = "whenever";
    const { ok, errors } = validateGuidelineContent(c);
    expect(ok).toBe(false);
    expect(errors.join(" ")).toMatch(/Cite at least one source/);
    expect(errors.join(" ")).toMatch(/red flags/);
    expect(errors.join(" ")).toMatch(/dose must start with a number/);
    expect(errors.join(" ")).toMatch(/frequency "whenever" cannot be read/);
  });

  test("a regimen the safety check blocks for a healthy adult is an error", () => {
    const c = good();
    c.regimens[0].drugs = [
      { drugName: "Warfarin", dose: "5 mg", route: "Oral", frequency: "Once daily", duration: "Ongoing", note: "" },
      { drugName: "Aspirin", dose: "75 mg", route: "Oral", frequency: "Once daily", duration: "Ongoing", note: "" },
    ];
    expect(validateGuidelineContent(c).errors.join(" ")).toMatch(/blocked by the safety check even for a healthy adult/);
  });

  test("drugs MedPilot cannot check, and aliases another guideline uses, are warnings to acknowledge", () => {
    const c = good();
    c.aliases.push("gout");
    c.regimens[0].drugs[0].drugName = "Permethrin";
    const result = validateGuidelineContent(c, { otherGuidelines: GUIDELINES });
    expect(result.ok).toBe(true);
    expect(result.warnings.join(" ")).toMatch(/permethrin cannot be safety-checked/);
    expect(result.warnings.join(" ")).toMatch(/"gout" also matches the guideline "Gout/);
  });
});
