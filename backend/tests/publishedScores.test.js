const { egfrCkdEpi2009 } = require("../utils/guidelines");
const { computeIdrs, computeKfre, computePce, computePublishedScores, kfreRisk, KFRE_BASELINES } = require("../utils/publishedScores");

// Expected values below were calculated independently (by hand / a separate script) from the published tables and
// equations, not by calling the code under test.

const idrsInput = (over = {}) => ({
  age: 42,
  sex: "FEMALE",
  waistCm: 85,
  physicalActivity: "MODERATE",
  familyHistoryDiabetes: "ONE_PARENT",
  hasDiabetes: false,
  ...over,
});

describe("IDRS", () => {
  test("case 1: 42-year-old woman, waist 85, moderate activity, one parent = 20+10+10+10 = 50 (moderate)", () => {
    const r = computeIdrs(idrsInput());
    expect(r.status).toBe("ok");
    expect(r.value).toBe(50);
    expect(r.level).toBe("medium");
    expect(r.details.points).toEqual({ age: 20, waist: 10, physicalActivity: 10, familyHistory: 10 });
  });

  test("case 2: 55-year-old man, waist 102, sedentary, both parents = 30+20+30+20 = 100 (high)", () => {
    const r = computeIdrs(idrsInput({ age: 55, sex: "MALE", waistCm: 102, physicalActivity: "SEDENTARY", familyHistoryDiabetes: "BOTH_PARENTS" }));
    expect(r.value).toBe(100);
    expect(r.level).toBe("high");
  });

  test("case 3: 28-year-old woman, waist 70, vigorous, no family history = 0 (low)", () => {
    const r = computeIdrs(idrsInput({ age: 28, waistCm: 70, physicalActivity: "VIGOROUS", familyHistoryDiabetes: "NONE" }));
    expect(r.value).toBe(0);
    expect(r.level).toBe("low");
  });

  test("case 4: 50-year-old man, waist 95, mild activity, one parent = 30+10+20+10 = 70 (high)", () => {
    const r = computeIdrs(idrsInput({ age: 50, sex: "MALE", waistCm: 95, physicalActivity: "MILD" }));
    expect(r.value).toBe(70);
    expect(r.level).toBe("high");
  });

  test("age bands change at 35 and 50", () => {
    const at = (age) => computeIdrs(idrsInput({ age, waistCm: 70, physicalActivity: "VIGOROUS", familyHistoryDiabetes: "NONE" })).value;
    expect([at(34), at(35), at(49), at(50)]).toEqual([0, 20, 20, 30]);
  });

  test("waist bands depend on sex: women 80 and 90 cm, men 90 and 100 cm", () => {
    const base = { age: 20, physicalActivity: "VIGOROUS", familyHistoryDiabetes: "NONE" };
    const at = (sex, waistCm) => computeIdrs(idrsInput({ ...base, sex, waistCm })).value;
    expect([at("FEMALE", 79.9), at("FEMALE", 80), at("FEMALE", 89.9), at("FEMALE", 90)]).toEqual([0, 10, 10, 20]);
    expect([at("MALE", 89.9), at("MALE", 90), at("MALE", 99.9), at("MALE", 100)]).toEqual([0, 10, 10, 20]);
  });

  test("category cut-offs: 20 low, 30 moderate, 50 moderate, 60 high", () => {
    const withScore = (over) => computeIdrs(idrsInput({ age: 20, waistCm: 70, familyHistoryDiabetes: "NONE", ...over }));
    expect(withScore({ physicalActivity: "MILD" }).level).toBe("low"); // 20
    expect(withScore({ physicalActivity: "SEDENTARY" }).level).toBe("medium"); // 30
    expect(withScore({ physicalActivity: "SEDENTARY", familyHistoryDiabetes: "BOTH_PARENTS" }).level).toBe("medium"); // 50
    expect(withScore({ physicalActivity: "SEDENTARY", familyHistoryDiabetes: "BOTH_PARENTS", age: 40 }).level).toBe("high"); // 70
  });

  test("names every missing input and never guesses a value", () => {
    const r = computeIdrs({ age: 40, sex: "MALE" });
    expect(r.status).toBe("insufficient_data");
    expect(r.value).toBeNull();
    expect(r.level).toBeNull();
    expect(r.missingInputs.map((m) => m.name)).toEqual(["waistCm", "physicalActivity", "familyHistoryDiabetes"]);
    expect(r.missingInputs[0].where).toMatch(/risk profile/i);
  });

  test("is not applicable to a patient with known diabetes", () => {
    const r = computeIdrs(idrsInput({ hasDiabetes: true }));
    expect(r.status).toBe("not_applicable");
    expect(r.reason).toMatch(/known diabetes/);
    expect(r.value).toBeNull();
  });

  test("computes with unknown diabetes status but says so", () => {
    const r = computeIdrs(idrsInput({ hasDiabetes: null }));
    expect(r.status).toBe("ok");
    expect(r.notes.join(" ")).toMatch(/not recorded/);
  });

  test("states that it is a screening score with limits", () => {
    const r = computeIdrs(idrsInput());
    expect(r.limits).toMatch(/screening score for undiagnosed/);
    expect(r.source).toMatch(/Mohan/);
  });

  test("says that the 2005 paper had three activity steps and only a 60 cut-off, and that this is the later MDRF form", () => {
    const r = computeIdrs(idrsInput());
    expect(r.source).toMatch(/three-step activity item/);
    expect(r.source).toMatch(/later Madras Diabetes Research Foundation form/);
    expect(r.limits).toMatch(/only a score of 60 or more/);
    expect(r.limits).toMatch(/72\.5%/);
  });
});

// The eGFR fed to KFRE is CKD-EPI 2009 (the equation the multinational 2016 KFRE was derived with). Expected values come from a separate
// Python calculation of the Levey 2009 constants (141, 0.993, -1.209, k 0.7/0.9, a -0.329/-0.411, 1.018 female), not from the code under test:
//   60 M creatinine 2.5 -> 26.9 ; 70 F 3.0 -> 15.1 ; 75 F 1.1 -> 49.1 ; 50 M 1.0 -> 87.4 ; 60 M 1.3 -> 59.3 (CKD-EPI 2021 gives 28.7, 16.2, 52.4, 91.7, 62.9)
describe("CKD-EPI 2009 eGFR for KFRE", () => {
  test.each([
    [60, "MALE", 2.5, 26.9],
    [70, "FEMALE", 3.0, 15.1],
    [75, "FEMALE", 1.1, 49.1],
    [50, "MALE", 1.0, 87.4],
    [60, "MALE", 1.3, 59.3],
  ])("%i %s creatinine %f -> %f", (age, gender, creatinine, expected) => {
    expect(egfrCkdEpi2009({ creatinine, age, gender })).toBe(expected);
  });

  test("returns null for a missing creatinine, an unknown sex or a minor", () => {
    expect(egfrCkdEpi2009({ creatinine: null, age: 60, gender: "MALE" })).toBeNull();
    expect(egfrCkdEpi2009({ creatinine: 1, age: 60, gender: "OTHER" })).toBeNull();
    expect(egfrCkdEpi2009({ creatinine: 1, age: 17, gender: "MALE" })).toBeNull();
  });
});
describe("KFRE", () => {
  test("matches the published equation for hand-calculated cases (non-North American baseline)", () => {
    // 60 M, eGFR 30, uACR 300: L = 1.27144 -> 2y 5.863%, 5y 20.860%
    const a = kfreRisk({ age: 60, sex: "MALE", egfr: 30, uacr: 300 });
    expect(a.twoYear).toBeCloseTo(0.058629, 5);
    expect(a.fiveYear).toBeCloseTo(0.208598, 5);
    // 70 F, eGFR 20, uACR 1000: L = 2.46103 -> 2y 18.005%, 5y 53.638%
    const b = kfreRisk({ age: 70, sex: "FEMALE", egfr: 20, uacr: 1000 });
    expect(b.twoYear).toBeCloseTo(0.180054, 5);
    expect(b.fiveYear).toBeCloseTo(0.536383, 5);
  });

  test("North American baselines give the higher figures from the same linear predictor", () => {
    const na = kfreRisk({ age: 60, sex: "MALE", egfr: 30, uacr: 300 }, "northAmerica");
    expect(na.twoYear).toBeCloseTo(0.086327, 5);
    expect(na.fiveYear).toBeCloseTo(0.245626, 5);
    expect(KFRE_BASELINES.northAmerica.fiveYear).toBe(0.924);
  });

  test("reports 2- and 5-year risk from lab-derived eGFR", () => {
    // creatinine 2.5, 60 M -> CKD-EPI 2009 eGFR 26.9 ; uACR 300
    const r = computeKfre({ age: 60, sex: "MALE", creatinine: 2.5, uacr: 300 });
    expect(r.status).toBe("ok");
    expect(r.details.egfr).toBe(26.9);
    expect(r.details.egfrEquation).toBe("CKD-EPI 2009");
    expect(r.details.calibration).toBe("non-North American");
    expect(r.value).toBeCloseTo(r.details.fiveYearPercent, 5);
    // independent calculation (eGFR 26.9): L = 1.61660 -> 2-year 8.2%, 5-year 28.1%
    expect(r.details.fiveYearPercent).toBe(28.1);
    expect(r.details.twoYearPercent).toBe(8.2);
    expect(r.details.twoYearPercent).toBeLessThan(r.details.fiveYearPercent);
    expect(r.level).toBe("high");
    expect(r.limits).toMatch(/Canadian/);
  });

  test("risk bands: low under 5%, medium from 5%, high from 15%", () => {
    // 75 F, creatinine 1.1, uACR 30 -> eGFR 49.1, 5-year 0.55%: low ; 60 M, creatinine 2.5, uACR 30 -> eGFR 26.9, 5-year 11.0%: medium
    expect(computeKfre({ age: 75, sex: "FEMALE", creatinine: 1.1, uacr: 30 }).level).toBe("low");
    const medium = computeKfre({ age: 60, sex: "MALE", creatinine: 2.5, uacr: 30 });
    expect(medium.level).toBe("medium");
    expect(medium.details.fiveYearFraction).toBeGreaterThanOrEqual(0.05);
    expect(medium.details.fiveYearFraction).toBeLessThan(0.15);
  });

  test("is not applicable when eGFR is 60 or more, with the reason", () => {
    const r = computeKfre({ age: 50, sex: "MALE", creatinine: 1.0, uacr: 300 });
    expect(r.status).toBe("not_applicable");
    expect(r.reason).toMatch(/87\.4/);
    expect(r.reason).toMatch(/CKD-EPI 2009/);
    expect(r.value).toBeNull();
    expect(r.level).toBeNull();
  });

  test("applicability is judged on the 2009 eGFR: 60 M creatinine 1.3 is 62.9 by CKD-EPI 2021 but 59.3 by 2009, so the score applies", () => {
    const r = computeKfre({ age: 60, sex: "MALE", creatinine: 1.3, uacr: 300 });
    expect(r.status).toBe("ok");
    expect(r.details.egfr).toBe(59.3);
    // independent calculation: L = -1.99082 -> 2-year 0.23%, 5-year 0.89%
    expect(r.details.fiveYearPercent).toBe(0.9);
    expect(r.level).toBe("low");
  });

  test("an eGFR of exactly 60.0 by the 2009 equation is not applicable (65 M creatinine 1.25)", () => {
    expect(computeKfre({ age: 65, sex: "MALE", creatinine: 1.25, uacr: 300 }).status).toBe("not_applicable");
  });

  test("the limits say which eGFR was used and that it matches the derivation", () => {
    const text = computeKfre({ age: 60, sex: "MALE", creatinine: 2.5, uacr: 300 }).limits;
    expect(text).toMatch(/CKD-EPI 2009/);
    expect(text).toMatch(/derived with/);
    expect(text).toMatch(/CKD-EPI 2021/);
  });

  test("an invalid uACR is not applicable rather than guessed", () => {
    expect(computeKfre({ age: 60, sex: "MALE", creatinine: 2.5, uacr: 0 }).status).toBe("not_applicable");
  });

  test("names missing inputs: no uACR means insufficient data, not low risk", () => {
    const r = computeKfre({ age: 60, sex: "MALE", creatinine: 2.5 });
    expect(r.status).toBe("insufficient_data");
    expect(r.level).toBeNull();
    expect(r.missingInputs.map((m) => m.name)).toEqual(["uacr"]);
    expect(r.missingInputs[0].where).toMatch(/UACR/);
  });
});

describe("Pooled Cohort Equations", () => {
  const pce = (over = {}) => ({
    age: 55,
    sex: "FEMALE",
    totalCholesterol: 213,
    hdl: 50,
    systolicBp: 120,
    onBpTreatment: false,
    smokingStatus: "NEVER",
    hasDiabetes: false,
    ...over,
  });

  test("55-year-old woman, TC 213, HDL 50, SBP 120, untreated, non-smoker, no diabetes: 2.1% (2013 guideline example)", () => {
    const r = computePce(pce());
    expect(r.status).toBe("ok");
    expect(r.value).toBe(2.1);
    expect(r.level).toBe("low");
  });

  test("60-year-old woman, TC 200, HDL 45, SBP 150 treated, smoker, diabetic: 25.6%, high", () => {
    const r = computePce(pce({ age: 60, totalCholesterol: 200, hdl: 45, systolicBp: 150, onBpTreatment: true, smokingStatus: "CURRENT", hasDiabetes: true }));
    expect(r.value).toBe(25.6);
    expect(r.level).toBe("high");
  });

  test("55-year-old man, same profile: 5.4%, medium", () => {
    const r = computePce(pce({ sex: "MALE" }));
    expect(r.value).toBe(5.4);
    expect(r.level).toBe("medium");
  });

  test("a former smoker is treated as a non-smoker and the note says so", () => {
    const former = computePce(pce({ smokingStatus: "FORMER" }));
    expect(former.value).toBe(computePce(pce()).value);
    expect(former.notes.join(" ")).toMatch(/former smoker/);
  });

  test("limits name the South Asian under-estimation and the non-Black equation", () => {
    const r = computePce(pce());
    expect(r.limits).toMatch(/under-estimate/);
    expect(r.limits).toMatch(/white or other/);
  });

  test("treated BP, smoking and diabetes status are required, not defaulted to no", () => {
    const r = computePce(pce({ onBpTreatment: null, smokingStatus: null, hasDiabetes: undefined }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["onBpTreatment", "smokingStatus", "hasDiabetes"]);
  });

  test("outside age 40 to 79 or the equations' ranges is not applicable", () => {
    expect(computePce(pce({ age: 39 })).status).toBe("not_applicable");
    expect(computePce(pce({ age: 80 })).status).toBe("not_applicable");
    expect(computePce(pce({ hdl: 120 })).reason).toMatch(/HDL/);
  });
});

describe("computePublishedScores", () => {
  test("an empty record yields four insufficient_data results, none with a value", () => {
    const scores = computePublishedScores({});
    expect(scores.map((s) => s.id)).toEqual(["idrs", "kfre", "pce", "findrisc"]);
    scores.forEach((s) => {
      expect(s.status).toBe("insufficient_data");
      expect(s.value).toBeNull();
      expect(s.level).toBeNull();
      expect(s.missingInputs.length).toBeGreaterThan(0);
    });
  });

  test("every result carries the documented fields", () => {
    for (const s of computePublishedScores({ age: 60, sex: "MALE" })) {
      expect(Object.keys(s)).toEqual(expect.arrayContaining(["id", "name", "status", "value", "unit", "category", "inputsUsed", "missingInputs", "source", "limits"]));
    }
  });
});
