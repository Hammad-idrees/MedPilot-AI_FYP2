const { containsPhrase, mentionsAffirmatively } = require("../utils/drugMatching");
const { cockcroftGault, resolveRenalFunction } = require("../utils/renalFunction");
const { parseDose, convertDose, dosesPerDay, evaluateDosing } = require("../utils/dosing");
const {
  checkInteractions,
  checkAllergies,
  checkContraindications,
  checkDuplicateTherapy,
  runSafetyCheck,
} = require("../utils/medicationSafety");
const { INTERACTIONS, DOSE_GUIDE, DRUG_CLASSES } = require("../data/drugDatabase");
const { ALL_INTERACTIONS } = require("../data/interactions");
const { RENAL_RULES, HEPATIC_CAUTION, DAILY_MAX_MG } = require("../data/renalRules");

const rx = (drugName, dose = "", frequency = "") => ({ drugName, dose, frequency });
const ids = (flags) => flags.map((f) => f.id);
const has = (flags, prefix) => flags.some((f) => f.id.startsWith(prefix));

describe("drug matching", () => {
  test("matches whole words, not fragments", () => {
    expect(containsPhrase("Aspirin 75mg", "aspirin")).toBe(true);
    expect(containsPhrase("Co-Trimoxazole", "co-trimoxazole")).toBe(true);
    expect(containsPhrase("Mefenamic Acid", "mefenamic acid")).toBe(true);
    expect(containsPhrase("Paracetamolol", "paracetamol")).toBe(false);
  });

  test("a plural in the record matches the singular term but not the reverse", () => {
    expect(containsPhrase("NSAIDs", "nsaid")).toBe(true);
    expect(containsPhrase("nsaid", "nsaids")).toBe(false);
  });

  test("negated mentions do not count", () => {
    expect(mentionsAffirmatively("pregnant", "pregnant")).toBe(true);
    expect(mentionsAffirmatively("Not pregnant", "pregnant")).toBe(false);
    expect(mentionsAffirmatively("no history of asthma", "asthma")).toBe(false);
    expect(mentionsAffirmatively("Hypertension, asthma", "asthma")).toBe(true);
  });
});

describe("renal function", () => {
  const base = { ageYears: 70, weightKg: 70, creatinineMgDl: 1.4 };

  test("Cockcroft-Gault for a male and a female", () => {
    expect(cockcroftGault({ ...base, gender: "MALE" })).toBe(48.6);
    expect(cockcroftGault({ ...base, gender: "FEMALE" })).toBe(41.3);
  });

  test("non-male, non-female patients use the conservative factor", () => {
    expect(cockcroftGault({ ...base, gender: "OTHER" })).toBe(41.3);
  });

  test("returns null when an input is missing or the patient is a child", () => {
    expect(cockcroftGault({ ...base, gender: "MALE", weightKg: null })).toBeNull();
    expect(cockcroftGault({ ...base, gender: "MALE", ageYears: 12 })).toBeNull();
    expect(cockcroftGault({ ...base, gender: "MALE", creatinineMgDl: 0 })).toBeNull();
  });

  test("a manual value beats the lab-derived one", () => {
    const renal = resolveRenalFunction({
      manualCrcl: 22,
      latestCreatinine: { value: 1, date: new Date() },
      patient: { ...base, gender: "MALE" },
    });
    expect(renal).toMatchObject({ crcl: 22, source: "manual" });
  });

  test("derives from the latest creatinine and marks an old one as stale", () => {
    const now = new Date("2026-09-30");
    const fresh = resolveRenalFunction({ latestCreatinine: { value: 1.4, date: new Date("2026-09-01") }, patient: { ...base, gender: "MALE" }, now });
    const old = resolveRenalFunction({ latestCreatinine: { value: 1.4, date: new Date("2026-03-01") }, patient: { ...base, gender: "MALE" }, now });
    expect([fresh.source, fresh.stale, old.stale]).toEqual(["lab", false, true]);
  });

  test("is unavailable without a creatinine", () => {
    expect(resolveRenalFunction({ latestCreatinine: null, patient: base }).source).toBe("unavailable");
  });
});

describe("dose parsing", () => {
  test("parses values and units", () => {
    expect(parseDose("500 mg")).toEqual({ value: 500, unit: "mg" });
    expect(parseDose("0.5g")).toEqual({ value: 0.5, unit: "g" });
    expect(parseDose("2 tablets")).toEqual({ value: 2, unit: "tablets" });
    expect(parseDose("as directed")).toEqual({ value: null, unit: null });
  });

  test("converts between mass units and refuses non-mass ones", () => {
    expect(convertDose(parseDose("0.25 mg"), "mcg")).toBe(250);
    expect(convertDose(parseDose("1 g"), "mg")).toBe(1000);
    expect(convertDose(parseDose("500"), "mg")).toBe(500);
    expect(convertDose(parseDose("2 tablets"), "mg")).toBeNull();
  });

  test.each([
    ["Once daily", 1],
    ["Twice daily", 2],
    ["Three times daily", 3],
    ["Four times daily", 4],
    ["Every 6h", 4],
    ["Every 8h", 3],
    ["Every 12h", 2],
    ["Weekly", 1 / 7],
    ["As needed (PRN)", null],
    ["", null],
  ])("%s is %p doses a day", (frequency, expected) => {
    expect(dosesPerDay(frequency)).toBe(expected);
  });
});

describe("dosing", () => {
  const dose = (drugs, options) => evaluateDosing(drugs, options);

  test("a dose in range has no flag and reports its range", () => {
    const { rows, flags } = dose([rx("Amoxicillin", "500 mg")]);
    expect(flags).toEqual([]);
    expect(rows[0]).toMatchObject({ guideKey: "amoxicillin", status: "ok", recommended: { min: 250, max: 1000 } });
  });

  test("1 g of amoxicillin, the standard pneumonia dose, is in range; 2 g is not", () => {
    expect(dose([rx("Amoxicillin", "1 g")]).flags).toEqual([]);
    expect(dose([rx("Amoxicillin", "2 g")]).flags[0]).toMatchObject({ id: expect.stringMatching(/^dose:amoxicillin:high/) });
  });

  test("topical and inhaled drugs skip every dose check, and unrelated routes that merely contain the letters do not", () => {
    const gel = { drugName: "Diclofenac", dose: "1 g", route: "Topical", frequency: "Four times daily" };
    expect(dose([gel], { crcl: 20 })).toEqual({ rows: [], flags: [], unchecked: [] });
    const clear = { drugName: "Amoxicillin", dose: "2 g", route: "Clear liquid by mouth", frequency: "Three times daily" };
    expect(dose([clear]).flags.length).toBeGreaterThan(0); // "clear" is not an ear route
    expect(dose([{ ...gel, route: "Oral", dose: "100 mg" }]).rows).toHaveLength(1);
  });

  test("an inhaled or topical dose is not compared with the oral reference range", () => {
    const inhaled = { drugName: "Salbutamol", dose: "100 mcg", route: "Inhaled", frequency: "As needed (PRN)" };
    expect(dose([inhaled])).toEqual({ rows: [], flags: [], unchecked: [] });
    // the same drug by mouth is still checked
    expect(dose([{ ...inhaled, route: "Oral", dose: "100 mcg" }]).rows).toHaveLength(1);
  });

  test("compares in the guide's unit", () => {
    expect(dose([rx("Digoxin", "0.25 mg")]).rows[0]).toMatchObject({ proposed: 250, status: "ok" });
    expect(dose([rx("Amoxicillin", "0.5 g")]).rows[0].status).toBe("ok");
  });

  test("above max is a warning, far above max is critical", () => {
    expect(dose([rx("Ibuprofen", "600 mg")]).flags[0]).toMatchObject({ id: expect.stringMatching(/^dose:ibuprofen:high@0:/), severity: "warning" });
    expect(dose([rx("Ibuprofen", "1000 mg")]).flags[0].severity).toBe("critical");
  });

  test("below the minimum is informational", () => {
    expect(dose([rx("Paracetamol", "100 mg")]).flags[0]).toMatchObject({ id: expect.stringMatching(/^dose:paracetamol:low@0:/), severity: "info" });
  });

  test("a dose that is not a mass is left unjudged", () => {
    const { rows, flags } = dose([rx("Amoxicillin", "2 tablets")]);
    expect(rows[0].status).toBe("unknown");
    expect(flags).toEqual([]);
  });

  test("reduces the recommended range for renally cleared drugs", () => {
    expect(dose([rx("Lisinopril", "20 mg")], { crcl: 25 }).rows[0]).toMatchObject({ renalAdjusted: true, recommended: { min: 1.25, max: 20 } });
    expect(dose([rx("Lisinopril", "20 mg")], { crcl: 45 }).rows[0].recommended.max).toBe(30);
    expect(dose([rx("Losartan", "100 mg")], { crcl: 25 }).rows[0].renalAdjusted).toBe(false);
  });

  test("avoids metformin under 30 mL/min (critical)", () => {
    const { flags } = dose([rx("Metformin", "500 mg", "Twice daily")], { crcl: 25 });
    expect(has(flags, "renal:metformin:avoid")).toBe(true);
    expect(flags.find((f) => f.id.startsWith("renal:metformin:avoid")).severity).toBe("critical");
  });

  test("caps metformin's daily total at 1000 mg between 30 and 44 mL/min", () => {
    const over = dose([rx("Metformin", "1000 mg", "Twice daily")], { crcl: 40 }).flags;
    const ok = dose([rx("Metformin", "500 mg", "Twice daily")], { crcl: 40 }).flags;
    expect(has(over, "renal:metformin:daily")).toBe(true);
    expect(has(ok, "renal:metformin:daily")).toBe(false);
  });

  test("without a clearance, kidney-restricted drugs get a warning instead of silence", () => {
    const { flags } = dose([rx("Metformin", "500 mg", "Twice daily")], { crcl: null });
    expect(flags).toHaveLength(1);
    expect(flags[0]).toMatchObject({ severity: "warning", id: expect.stringMatching(/^renal:metformin:unknown@0:/) });
    expect(dose([rx("Amoxicillin", "500 mg")], { crcl: null }).flags).toEqual([]);
  });

  test("warns about dose reduction below the reduceBelow threshold", () => {
    expect(has(dose([rx("Ciprofloxacin", "500 mg")], { crcl: 20 }).flags, "renal:ciprofloxacin:reduce")).toBe(true);
    expect(has(dose([rx("Ciprofloxacin", "500 mg")], { crcl: 80 }).flags, "renal:ciprofloxacin:reduce")).toBe(false);
  });

  test("hepatic cautions scale with the impairment", () => {
    const status = (hepaticStatus) => dose([rx("Paracetamol", "500 mg")], { hepaticStatus }).flags.filter((f) => f.id.startsWith("hepatic:paracetamol"));
    expect(status("Normal")).toEqual([]);
    expect(status("Mild impairment")[0].severity).toBe("info");
    expect(status("Severe impairment")[0].severity).toBe("warning");
  });
});

describe("interactions", () => {
  test("flags a new drug against an existing one in either order", () => {
    expect(ids(checkInteractions([rx("Aspirin")], [rx("Warfarin")]))).toEqual(["interaction:warfarin+aspirin"]);
    expect(ids(checkInteractions([rx("Warfarin")], [rx("Aspirin")]))).toEqual(["interaction:warfarin+aspirin"]);
  });

  test("flags two newly prescribed drugs", () => {
    expect(checkInteractions([rx("Warfarin"), rx("Ibuprofen")], [])[0].severity).toBe("critical");
  });

  test("ignores interactions between drugs the patient already takes", () => {
    expect(checkInteractions([rx("Paracetamol")], [rx("Warfarin"), rx("Aspirin")])).toEqual([]);
  });

  test("does not match a longer, different word", () => {
    expect(checkInteractions([rx("Aspirinase")], [rx("Warfarin")])).toEqual([]);
  });
});

describe("allergies", () => {
  test("class allergy catches a member drug, including a hyphenated combination", () => {
    expect(ids(checkAllergies([rx("Co-Amoxiclav")], "Penicillin"))).toEqual(["allergy:penicillin:co amoxiclav"]);
    expect(checkAllergies([rx("Penicillin V")], "penicillin allergy")[0].severity).toBe("critical");
  });

  test("a class named in the plural still matches", () => {
    expect(checkAllergies([rx("Ibuprofen")], "NSAIDs, dust")).toHaveLength(1);
  });

  test("sulfa allergy catches co-trimoxazole", () => {
    expect(checkAllergies([rx("Co-trimoxazole")], "Sulfa drugs")).toHaveLength(1);
  });

  test("a direct drug name in the allergy record is caught", () => {
    expect(ids(checkAllergies([rx("Aspirin")], "Allergic to aspirin"))).toEqual(["allergy:direct:allergic to aspirin:aspirin"]);
  });

  test("negated or empty allergy records raise nothing", () => {
    expect(checkAllergies([rx("Amoxicillin")], "No known allergies")).toEqual([]);
    expect(checkAllergies([rx("Amoxicillin")], "no penicillin allergy")).toEqual([]);
    expect(checkAllergies([rx("Amoxicillin")], "")).toEqual([]);
    expect(checkAllergies([rx("Amoxicillin")], null)).toEqual([]);
  });

  test("an unrelated allergy raises nothing", () => {
    expect(checkAllergies([rx("Amoxicillin")], "Peanuts, latex")).toEqual([]);
  });
});

describe("contraindications", () => {
  test("matches a condition inside a longer description", () => {
    const flags = checkContraindications([rx("Metformin")], "Hypertension, CKD stage 3");
    expect(flags[0]).toMatchObject({ severity: "critical" });
  });

  test("does not fire on negated conditions", () => {
    expect(checkContraindications([rx("Warfarin")], "Not pregnant")).toEqual([]);
    expect(checkContraindications([rx("Warfarin")], "Pregnant")).toHaveLength(1);
  });

  test("raises nothing without conditions", () => {
    expect(checkContraindications([rx("Metformin")], "")).toEqual([]);
  });
});

describe("duplicate therapy", () => {
  test("two drugs of one class with one new", () => {
    const [flag] = checkDuplicateTherapy([rx("Atorvastatin")], [rx("Simvastatin")]);
    expect(flag).toMatchObject({ class: "Statin", severity: "warning" });
    expect(flag.message).toMatch(/atorvastatin \+ simvastatin/);
  });

  test("prescribing a drug the patient already takes is reported as a repeat", () => {
    const [flag] = checkDuplicateTherapy([rx("Amlodipine")], [rx("Amlodipine")]);
    expect(flag.message).toMatch(/already in the patient's current medications/);
  });

  test("two existing drugs of one class are not the prescriber's problem", () => {
    expect(checkDuplicateTherapy([rx("Paracetamol")], [rx("Atorvastatin"), rx("Simvastatin")])).toEqual([]);
  });
});

describe("runSafetyCheck", () => {
  test("a clean prescription is safe", () => {
    const result = runSafetyCheck({ prescription: [{ ...rx("Paracetamol", "500 mg"), frequency: "Twice daily" }], patient: { allergies: "", chronicDiseases: "" } });
    expect(result.summary).toEqual({
      total: 0, critical: 0, warning: 0, info: 0,
      unrecognised: [], unrecognisedExisting: [], doseUnchecked: [], interactionUnchecked: [],
      safe: true,
    });
  });

  test("counts flags by severity and lists the most severe first", () => {
    const result = runSafetyCheck({
      prescription: [rx("Amoxicillin", "500 mg"), rx("Ibuprofen", "600 mg")],
      existingMeds: [rx("Warfarin")],
      patient: { allergies: "Penicillin", chronicDiseases: "" },
    });
    expect(result.summary.critical).toBeGreaterThanOrEqual(2);
    expect(result.summary.warning).toBeGreaterThanOrEqual(1);
    expect(result.flags[0].severity).toBe("critical");
    expect(result.flags.map((f) => f.severity)).toEqual([...result.flags.map((f) => f.severity)].sort((a, b) => ["critical", "warning", "info"].indexOf(a) - ["critical", "warning", "info"].indexOf(b)));
    expect(result.summary.total).toBe(result.flags.length);
  });

  test("dose and renal flags feed the summary", () => {
    const result = runSafetyCheck({
      prescription: [rx("Metformin", "500 mg", "Twice daily")],
      patient: {},
      renal: { crcl: 20, source: "manual" },
    });
    expect(has(result.doseFlags, "renal:metformin:avoid")).toBe(true);
    expect(result.summary.critical).toBeGreaterThanOrEqual(1);
    expect(result.renal.crcl).toBe(20);
  });
});

describe("knowledge base integrity", () => {
  test("interaction pairs are lowercase, use known severities and are not duplicated in either order", () => {
    const seen = new Set();
    INTERACTIONS.forEach(({ a, b, severity }) => {
      expect(a).toBe(a.toLowerCase());
      expect(b).toBe(b.toLowerCase());
      expect(["critical", "warning", "info"]).toContain(severity);
      const key = [a, b].sort().join("|");
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    });
  });

  test("dose guide ranges are sane and in a convertible unit", () => {
    Object.entries(DOSE_GUIDE).forEach(([name, g]) => {
      expect(name).toBe(name.toLowerCase());
      expect(g.adultMin).toBeLessThan(g.adultMax);
      expect(["mg", "g", "mcg"]).toContain(g.unit);
    });
  });

  test("renal and hepatic rules are consistent", () => {
    Object.entries(RENAL_RULES).forEach(([name, rule]) => {
      expect(name).toBe(name.toLowerCase());
      if (rule.avoidBelow != null && rule.reduceBelow != null) expect(rule.avoidBelow).toBeLessThan(rule.reduceBelow);
      expect(rule.note).toBeTruthy();
    });
    Object.keys(HEPATIC_CAUTION).forEach((name) => expect(name).toBe(name.toLowerCase()));
  });

  test("every class has at least two drugs", () => {
    DRUG_CLASSES.forEach((group) => expect(group.drugs.length).toBeGreaterThanOrEqual(2));
  });
});

describe("matching: negation, aliases and cross-reactivity", () => {
  test("a negation in another clause does not hide a condition", () => {
    expect(mentionsAffirmatively("Hypertension, no surgeries, Asthma", "asthma")).toBe(true);
    expect(mentionsAffirmatively("non-insulin dependent diabetes", "diabetes")).toBe(true);
    expect(mentionsAffirmatively("No asthma as a child; asthma now", "asthma")).toBe(true);
    expect(mentionsAffirmatively("No asthma", "asthma")).toBe(false);
  });

  test("the bisoprolol/asthma contraindication survives a negation elsewhere in the record", () => {
    expect(checkContraindications([rx("Bisoprolol")], "Hypertension, no surgeries, Asthma")[0]).toMatchObject({ severity: "critical" });
  });

  test("brand names and spelling variants reach the generic rules", () => {
    expect(containsPhrase("Brufen 400", "ibuprofen")).toBe(true);
    expect(ids(checkInteractions([rx("Brufen")], [rx("Coumadin")]))).toEqual(["interaction:warfarin+ibuprofen"]);
    expect(ids(checkAllergies([rx("Augmentin")], "Penicillin"))).toEqual(["allergy:penicillin:co amoxiclav"]);
    expect(checkAllergies([rx("Co-trimoxazole")], "Sulpha allergy")).toHaveLength(1);
    expect(checkDuplicateTherapy([rx("Lipitor")], [rx("Atorvastatin")])).toHaveLength(1);
  });

  test("co-trimoxazole inherits trimethoprim's warfarin interaction", () => {
    expect(ids(checkInteractions([rx("Co-trimoxazole")], [rx("Warfarin")]))).toContain("interaction:warfarin+trimethoprim");
  });

  test("an aspirin allergy flags other NSAIDs, and an NSAID allergy flags aspirin", () => {
    expect(checkAllergies([rx("Ibuprofen")], "Aspirin allergy").some((f) => f.allergen === "nsaid")).toBe(true);
    expect(checkAllergies([rx("Aspirin")], "NSAIDs").length).toBeGreaterThan(0);
  });

  test("not being allergic is not an allergy", () => {
    expect(checkAllergies([rx("Amoxicillin")], "Not allergic to penicillin")).toEqual([]);
    expect(checkAllergies([rx("Penicillin V")], "Not allergic to penicillin")).toEqual([]);
  });

  test("class-wide rules cover ACE/ARB pairs the hand-written list missed", () => {
    const [flag] = checkInteractions([rx("Candesartan")], [rx("Perindopril")]);
    expect(flag).toMatchObject({ severity: "critical" });
    expect(checkInteractions([rx("Captopril")], [rx("Spironolactone")])).toHaveLength(1);
  });

  test("a repeated ACE inhibitor is one duplicate flag, not two", () => {
    expect(checkDuplicateTherapy([rx("Lisinopril")], [rx("Lisinopril")])).toHaveLength(1);
  });
});

describe("pregnancy", () => {
  test("pregnancy supplied with the prescription triggers the contraindication", () => {
    const pregnant = runSafetyCheck({ prescription: [rx("Warfarin", "5 mg")], patient: { chronicDiseases: "" }, isPregnant: true });
    const notPregnant = runSafetyCheck({ prescription: [rx("Warfarin", "5 mg")], patient: { chronicDiseases: "" }, isPregnant: false });
    expect(pregnant.contraindications).toHaveLength(1);
    expect(notPregnant.contraindications).toEqual([]);
  });
});

describe("dosing: daily totals, parsing and acknowledgement ids", () => {
  const dose = (drugs, options) => evaluateDosing(drugs, options);

  test("the daily total is checked against the adult maximum", () => {
    const over = dose([rx("Metformin", "2000 mg", "Four times daily")]).flags.find((f) => f.id.startsWith("dailydose:metformin"));
    expect(over.severity).toBe("critical");
    expect(dose([rx("Paracetamol", "1000 mg", "Every 6h")]).flags.filter((f) => f.id.startsWith("dailydose"))).toEqual([]);
    const warn = dose([rx("Paracetamol", "1500 mg", "Every 6h")]).flags.find((f) => f.id.startsWith("dailydose:paracetamol"));
    expect(warn.severity).toBe("warning");
  });

  test("an as-needed drug has no daily total to check", () => {
    expect(dose([rx("Paracetamol", "1000 mg", "As needed (PRN)")]).flags.filter((f) => f.id.startsWith("dailydose"))).toEqual([]);
  });

  test("parses thousands separators, ranges and hostile units", () => {
    expect(parseDose("1,000 mg")).toEqual({ value: 1000, unit: "mg" });
    expect(parseDose("500-1000 mg")).toEqual({ value: 1000, unit: "mg" });
    expect(convertDose(parseDose("5 constructor"), "mg")).toBeNull();
    expect(convertDose(parseDose("5 toString"), "mg")).toBeNull();
  });

  test.each([
    ["Twice weekly", 2 / 7],
    ["Thrice daily", 3],
    ["BD", 2],
    ["TDS", 3],
    ["QID", 4],
    ["OD", 1],
    ["Three times a week", 3 / 7],
  ])("%s is %p doses a day", (frequency, expected) => {
    expect(dosesPerDay(frequency)).toBeCloseTo(expected, 5);
  });

  test("an acknowledgement cannot be reused after the dose changes", () => {
    const warn = dose([rx("Paracetamol", "1500 mg", "Every 6h")]).flags.find((f) => f.id.startsWith("dailydose:paracetamol"));
    const worse = dose([rx("Paracetamol", "5000 mg", "Every 6h")]).flags.find((f) => f.id.startsWith("dailydose:paracetamol"));
    expect(worse.id).not.toBe(warn.id);
  });

  test("two lines of the same drug get separate flags", () => {
    const flags = dose([rx("Ibuprofen", "600 mg"), rx("Ibuprofen", "650 mg")]).flags.filter((f) => f.id.startsWith("dose:ibuprofen:high"));
    expect(new Set(ids(flags)).size).toBe(2);
  });
});

describe("manual GFR", () => {
  const base = { prescription: [rx("Metformin", "500 mg", "Twice daily")], patient: {} };

  test("a manual value far above the lab-derived one needs an acknowledgement", () => {
    const result = runSafetyCheck({ ...base, renal: { crcl: 120, source: "manual", labCrcl: 26.8 } });
    expect(result.doseFlags.find((f) => f.id.startsWith("renal:manual-gfr")).severity).toBe("critical");
  });

  test("a value close to the lab one, or with no lab value, does not", () => {
    const close = runSafetyCheck({ ...base, renal: { crcl: 30, source: "manual", labCrcl: 26.8 } });
    const noLab = runSafetyCheck({ ...base, renal: { crcl: 120, source: "manual", labCrcl: null } });
    expect(has(close.doseFlags, "renal:manual-gfr")).toBe(false);
    expect(has(noLab.doseFlags, "renal:manual-gfr")).toBe(false);
  });

  test("the lab-derived clearance is reported even when a manual one is used", () => {
    const renal = resolveRenalFunction({
      manualCrcl: 90,
      latestCreatinine: { value: 2.5, date: new Date() },
      patient: { ageYears: 70, weightKg: 70, gender: "MALE" },
    });
    expect(renal).toMatchObject({ source: "manual", crcl: 90, labCrcl: 27.2 });
  });
});

describe("knowledge base with class-wide rules", () => {
  test("combined interaction list has no duplicate pairs and known severities", () => {
    const seen = new Set();
    ALL_INTERACTIONS.forEach(({ a, b, severity }) => {
      expect(["critical", "warning", "info"]).toContain(severity);
      const key = [a, b].sort().join("|");
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    });
    expect(ALL_INTERACTIONS.length).toBeGreaterThan(INTERACTIONS.length);
  });

  test("every daily maximum is positive and lowercase", () => {
    Object.entries(DAILY_MAX_MG).forEach(([name, max]) => {
      expect(name).toBe(name.toLowerCase());
      expect(max).toBeGreaterThan(0);
    });
  });
});

describe("drugs the knowledge base does not know (no flag is not 'safe')", () => {
  const { unrecognisedDrugs } = require("../utils/medicationSafety");

  test("a made-up drug is reported as not checked and the result is not marked safe", () => {
    const result = runSafetyCheck({ prescription: [rx("Zzzfakedrugol", "10mg")], patient: {}, renal: {} });
    expect(result.flags).toEqual([]);
    expect(result.unrecognised).toEqual(["zzzfakedrugol"]);
    expect(result.summary.unrecognised).toEqual(["zzzfakedrugol"]);
    expect(result.summary.safe).toBe(false);
  });

  test("a drug the rules cover is not reported, and a clean result stays safe", () => {
    const result = runSafetyCheck({ prescription: [rx("Amlodipine", "5mg")], patient: {}, renal: {} });
    expect(result.unrecognised).toEqual([]);
    expect(result.summary.safe).toBe(true);
  });

  test("a mix reports only the unknown one, and a brand name is recognised through its alias", () => {
    expect(unrecognisedDrugs([rx("Panadol"), rx("Madeupmycin"), rx("Brufen")])).toEqual(["madeupmycin"]);
  });

  test("anything the knowledge base mentions anywhere counts as known: dose table, class list, allergy class, interaction pair, contraindication", () => {
    const names = [
      ...Object.keys(DOSE_GUIDE),
      ...DRUG_CLASSES.flatMap((group) => group.drugs),
      ...ALL_INTERACTIONS.flatMap((pair) => [pair.a, pair.b]),
    ];
    expect(unrecognisedDrugs(names.map((name) => rx(name)))).toEqual([]);
  });

  test("a flagged unknown drug neighbour does not hide the unknown drug", () => {
    const result = runSafetyCheck({ prescription: [rx("Warfarin", "5mg"), rx("Ibuprofen", "400mg"), rx("Zzzfakedrugol")], existingMeds: [], patient: {}, renal: {} });
    expect(result.summary.critical).toBeGreaterThan(0);
    expect(result.unrecognised).toEqual(["zzzfakedrugol"]);
  });

  test("an empty or nameless entry is ignored rather than reported", () => {
    expect(unrecognisedDrugs([{ drugName: "" }, {}, rx("  ")])).toEqual([]);
  });
});
