const { runSafetyCheck, unrecognisedDrugs } = require("../utils/medicationSafety");
const { dosesPerDay } = require("../utils/dosing");

// "No flag" must never be read as "checked and safe". These cases were each reproduced as safe=true before the fix.
const rx = (drugName, dose = "", frequency = "Once daily", route = "") => ({ drugName, dose, frequency, route });
const check = (prescription, extra = {}) => runSafetyCheck({ prescription, patient: {}, renal: {}, ...extra });

describe("a drug the rules know only partly is not reported as safe", () => {
  test("a drug with no dose reference (methotrexate once daily) says its dose was not checked", () => {
    const result = check([rx("Methotrexate", "10mg")]);
    expect(result.summary.safe).toBe(false);
    expect(result.summary.doseUnchecked).toEqual([expect.objectContaining({ drug: "Methotrexate" })]);
    expect(result.summary.unrecognised).toEqual([]);
  });

  test("a drug with a dose reference and a readable dose is dose-checked", () => {
    const result = check([rx("Amoxicillin", "500mg", "Three times daily")]);
    expect(result.summary.doseUnchecked).toEqual([]);
    expect(result.summary.safe).toBe(true);
  });

  test("a dose that cannot be read is not checked, even for a drug with a reference range", () => {
    const result = check([rx("Amoxicillin", "one capsule", "Three times daily")]);
    expect(result.summary.doseUnchecked).toEqual([expect.objectContaining({ drug: "Amoxicillin" })]);
    expect(result.summary.safe).toBe(false);
  });

  test("inhaled and topical drugs are exempt from the dose check (their units cannot be compared with the table)", () => {
    const result = check([rx("Salbutamol", "100mcg", "Four times daily", "Inhaled")]);
    expect(result.summary.doseUnchecked).toEqual([]);
  });

  test("two drugs with no interaction rule between them (a DOAC and an antiplatelet) say interactions were not checked", () => {
    const result = check([rx("Rivaroxaban", "20mg"), rx("Clopidogrel", "75mg")]);
    expect(result.summary.safe).toBe(false);
    const drugs = result.summary.interactionUnchecked.map((entry) => entry.drug.toLowerCase());
    expect(drugs).toContain("rivaroxaban");
  });

  test("a single drug has nothing to interact with, so a missing interaction rule is not a gap", () => {
    expect(check([rx("Paracetamol", "500mg", "Four times daily")]).summary.interactionUnchecked).toEqual([]);
  });

  test("an existing medicine the rules do not know is listed, and stops the result being safe", () => {
    const result = check([rx("Ibuprofen", "400mg", "Three times daily")], { existingMeds: [{ drugName: "Xarelto" }, { drugName: "Zzzfakedrugol" }] });
    expect(result.summary.unrecognisedExisting).toEqual(["zzzfakedrugol"]);
    expect(result.summary.safe).toBe(false);
  });

  test("a current medicine with no interaction rule of its own is not a gap: the rules for the new drug apply to it by name", () => {
    const result = check([rx("Lisinopril", "10mg")], { existingMeds: [{ drugName: "Amlodipine" }] });
    expect(result.summary.interactionUnchecked).toEqual([]);
    expect(result.summary.safe).toBe(true);
  });
});

describe("what counts as a drug name", () => {
  test("a name with no Latin letters is reported, not dropped (Urdu warfarin)", () => {
    expect(unrecognisedDrugs([rx("وارفرین")])).toEqual(["وارفرین"]);
    const result = check([rx("وارفرین", "5mg")]);
    expect(result.summary.safe).toBe(false);
    expect(result.summary.unrecognised).toEqual(["وارفرین"]);
  });

  test("a name that is only punctuation is reported rather than ignored", () => {
    expect(unrecognisedDrugs([rx("—")])).toEqual(["—"]);
  });

  test("a blank entry is still ignored", () => {
    expect(unrecognisedDrugs([rx(""), rx("   "), {}])).toEqual([]);
  });

  test("in a combination product every part must be known: sitagliptin/metformin lists sitagliptin", () => {
    expect(unrecognisedDrugs([rx("Sitagliptin/Metformin")])).toEqual(["sitagliptin"]);
    expect(unrecognisedDrugs([rx("Metformin + Sitagliptin")])).toEqual(["sitagliptin"]);
  });

  test("hydrochlorothiazide written as HCTZ is recognised, so losartan/HCTZ meets the lithium rule", () => {
    expect(unrecognisedDrugs([rx("Losartan/HCTZ")])).toEqual([]);
    const result = check([rx("Losartan/HCTZ", "50mg")], { existingMeds: [{ drugName: "Lithium" }] });
    expect(result.flags.some((flag) => /lithium/i.test(flag.message) && /thiazide|hydrochlorothiazide/i.test(flag.message))).toBe(true);
  });

  test("hyphenated names are not split: co-amoxiclav and co-trimoxazole stay whole", () => {
    expect(unrecognisedDrugs([rx("Co-amoxiclav"), rx("Co-trimoxazole")])).toEqual([]);
  });
});

describe("brand names inherit the rules of their ingredients", () => {
  test("Augmentin and co-amoxiclav meet the amoxicillin rules (allopurinol rash, and the penicillin allergy)", () => {
    for (const name of ["Co-amoxiclav", "Augmentin"]) {
      const interaction = check([rx(name, "1g", "Three times daily")], { existingMeds: [{ drugName: "Allopurinol" }] });
      expect(interaction.interactions.length).toBeGreaterThan(0);
    }
  });

  test("Bactrim with a sulfa allergy is critical, and with methotrexate is an interaction", () => {
    const allergy = check([rx("Bactrim", "960mg", "Twice daily")], { patient: { allergies: "Sulfa" } });
    expect(allergy.summary.critical).toBeGreaterThan(0);
    const interaction = check([rx("Bactrim", "960mg", "Twice daily")], { existingMeds: [{ drugName: "Methotrexate" }] });
    expect(interaction.interactions.length).toBeGreaterThan(0);
  });
});

describe("how often a drug is taken", () => {
  test.each([
    ["3 times daily", 3],
    ["4 times daily", 4],
    ["2 x daily", 2],
    ["every 8 hours", 3],
    ["every 6 h", 4],
    ["Once daily", 1],
    ["Twice daily", 2],
    ["TDS", 3],
    ["once weekly", 1 / 7],
  ])("%s is %s a day", (text, perDay) => {
    expect(dosesPerDay(text)).toBeCloseTo(perDay, 5);
  });

  test("as needed has no daily count, and nonsense has none either", () => {
    expect(dosesPerDay("as needed")).toBeNull();
    expect(dosesPerDay("whenever")).toBeNull();
  });

  test("metformin 1000 mg three times a day written as '3 times daily' breaks the renal limit at CrCl 40", () => {
    const result = check([rx("Metformin", "1000mg", "3 times daily")], { renal: { crcl: 40 } });
    expect(result.summary.critical).toBeGreaterThan(0);
  });

  test("a drug with a daily maximum whose frequency cannot be read says its dose was not fully checked", () => {
    const result = check([rx("Metformin", "1000mg", "whenever")]);
    expect(result.summary.doseUnchecked).toEqual([expect.objectContaining({ drug: "Metformin" })]);
    expect(result.summary.safe).toBe(false);
  });
});
