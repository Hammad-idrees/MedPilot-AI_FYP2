const { describeCalculators, runCalculator, pooledCohortRisk, readInputs } = require("../utils/calculators");

const run = (id, input) => runCalculator(id, input);
const messageOf = (fn) => {
  try {
    fn();
  } catch (e) {
    return e.message;
  }
  return null;
};

describe("registry", () => {
  test("describes every calculator with named, typed inputs", () => {
    const list = describeCalculators();
    expect(list.map((c) => c.id)).toEqual(["bmi", "egfr", "cockcroft-gault", "curb65", "cha2ds2vasc", "ascvd-10yr"]);
    for (const calc of list) {
      expect(calc.name).toBeTruthy();
      expect(calc.inputs.length).toBeGreaterThan(0);
      for (const input of calc.inputs) expect(["number", "boolean", "choice"]).toContain(input.type);
    }
  });

  test("an unknown calculator is null, not an error", () => {
    expect(runCalculator("nope", {})).toBeNull();
  });
});

describe("input validation", () => {
  test("rejects missing, non-numeric and out-of-range values with the field named", () => {
    expect(messageOf(() => run("bmi", { heightCm: 170 }))).toBe("Weight is required");
    expect(messageOf(() => run("bmi", { weightKg: "heavy", heightCm: 170 }))).toBe("Weight must be a number");
    expect(messageOf(() => run("bmi", { weightKg: 70, heightCm: 5 }))).toMatch(/Height must be between 50 and 260 cm/);
    expect(messageOf(() => run("bmi", { weightKg: [70], heightCm: 170 }))).toBe("Weight must be a number");
    expect(messageOf(() => run("bmi", { weightKg: Infinity, heightCm: 170 }))).toBe("Weight must be a number");
  });

  test("accepts numeric strings, as a form would send them", () => {
    expect(run("bmi", { weightKg: "70", heightCm: "175" }).value).toBe(22.9);
  });

  test("rejects a bad choice and a non-boolean flag, and tolerates a non-object body", () => {
    expect(messageOf(() => run("egfr", { creatinine: 1, age: 50, sex: "X" }))).toMatch(/Sex must be one of/);
    expect(messageOf(() => run("cha2ds2vasc", { age: 70, sex: "MALE", hypertension: "yes" }))).toBe("Hypertension must be true or false");
    expect(messageOf(() => run("bmi", null))).toBe("Weight is required");
    expect(messageOf(() => run("bmi", [1, 2]))).toBe("Weight is required");
  });

  test("optional flags default to false", () => {
    expect(readInputs([{ name: "x", label: "X", type: "boolean", required: false }], {})).toEqual({ x: false });
  });
});

describe("BMI", () => {
  test.each([
    [50, 175, 16.3, "Underweight"],
    [70, 175, 22.9, "Normal weight"],
    [80, 175, 26.1, "Overweight"],
    [95, 175, 31, "Obesity class I"],
    [110, 175, 35.9, "Obesity class II"],
    [130, 175, 42.4, "Obesity class III"],
  ])("%d kg at %d cm is %d, %s", (weightKg, heightCm, value, category) => {
    expect(run("bmi", { weightKg, heightCm })).toMatchObject({ value, category });
  });

  test("also reports the Asian cut-offs, which differ from WHO", () => {
    const r = run("bmi", { weightKg: 72, heightCm: 170 }); // 24.9
    expect(r.details).toEqual({ whoCategory: "Normal weight", asianCategory: "Increased risk" });
    expect(run("bmi", { weightKg: 85, heightCm: 170 }).details.asianCategory).toBe("High risk");
  });
});

describe("kidney function", () => {
  test("eGFR matches the CKD-EPI 2021 equation and stages it", () => {
    const r = run("egfr", { creatinine: 1.0, age: 50, sex: "MALE" });
    expect(r.value).toBeGreaterThan(85);
    expect(r.value).toBeLessThan(95);
    expect(run("egfr", { creatinine: 3.0, age: 70, sex: "FEMALE" }).category).toMatch(/G4|G5/);
    expect(run("egfr", { creatinine: 0.7, age: 30, sex: "FEMALE" }).category).toMatch(/G1/);
  });

  test("Cockcroft-Gault gives the textbook value", () => {
    // (140-60) * 70 / (72 * 1.2) = 64.8
    expect(run("cockcroft-gault", { age: 60, weightKg: 70, creatinine: 1.2, sex: "MALE" }).value).toBe(64.8);
    // women: x 0.85
    expect(run("cockcroft-gault", { age: 60, weightKg: 70, creatinine: 1.2, sex: "FEMALE" }).value).toBe(55.1);
  });
});

describe("CURB-65", () => {
  const base = { confusion: false, bun: 12, respiratoryRate: 18, systolicBp: 125, diastolicBp: 80, age: 40 };

  test("a well adult scores 0 and is low severity", () => {
    expect(run("curb65", base)).toMatchObject({ value: 0, category: "Low severity" });
  });

  test("each criterion adds one point at its published threshold", () => {
    expect(run("curb65", { ...base, confusion: true }).value).toBe(1);
    expect(run("curb65", { ...base, bun: 19 }).value).toBe(0);
    expect(run("curb65", { ...base, bun: 20 }).value).toBe(1);
    expect(run("curb65", { ...base, respiratoryRate: 29 }).value).toBe(0);
    expect(run("curb65", { ...base, respiratoryRate: 30 }).value).toBe(1);
    expect(run("curb65", { ...base, systolicBp: 90 }).value).toBe(0);
    expect(run("curb65", { ...base, systolicBp: 89 }).value).toBe(1);
    expect(run("curb65", { ...base, diastolicBp: 61 }).value).toBe(0);
    expect(run("curb65", { ...base, diastolicBp: 60 }).value).toBe(1);
    expect(run("curb65", { ...base, age: 64 }).value).toBe(0);
    expect(run("curb65", { ...base, age: 65 }).value).toBe(1);
  });

  test("low blood pressure counts once even if both readings are low", () => {
    expect(run("curb65", { ...base, systolicBp: 80, diastolicBp: 50 }).value).toBe(1);
  });

  test("groups follow the BTS bands: 0-1 low, 2 moderate, 3-5 high", () => {
    expect(run("curb65", { ...base, confusion: true }).category).toBe("Low severity");
    expect(run("curb65", { ...base, confusion: true, age: 70 })).toMatchObject({ value: 2, category: "Moderate severity" });
    expect(run("curb65", { ...base, confusion: true, age: 70, bun: 30 })).toMatchObject({ value: 3, category: "High severity" });
    const worst = run("curb65", { confusion: true, bun: 40, respiratoryRate: 35, systolicBp: 80, diastolicBp: 50, age: 80 });
    expect(worst).toMatchObject({ value: 5, category: "High severity" });
    expect(worst.interpretation).toMatch(/critical care/);
  });
});

describe("CHA2DS2-VASc", () => {
  const base = { age: 50, sex: "MALE" };

  test("a man under 65 with no risk factors scores 0: no therapy", () => {
    const r = run("cha2ds2vasc", base);
    expect(r).toMatchObject({ value: 0, category: "Low risk" });
    expect(r.interpretation).toMatch(/no antithrombotic/);
  });

  test("scores each component with its weight", () => {
    expect(run("cha2ds2vasc", { ...base, heartFailure: true }).value).toBe(1);
    expect(run("cha2ds2vasc", { ...base, hypertension: true }).value).toBe(1);
    expect(run("cha2ds2vasc", { ...base, diabetes: true }).value).toBe(1);
    expect(run("cha2ds2vasc", { ...base, vascularDisease: true }).value).toBe(1);
    expect(run("cha2ds2vasc", { ...base, strokeTia: true }).value).toBe(2);
    expect(run("cha2ds2vasc", { ...base, age: 65 }).value).toBe(1);
    expect(run("cha2ds2vasc", { ...base, age: 74 }).value).toBe(1);
    expect(run("cha2ds2vasc", { ...base, age: 75 }).value).toBe(2);
    expect(run("cha2ds2vasc", { ...base, sex: "FEMALE" }).value).toBe(1);
  });

  test("a 72-year-old woman with hypertension and diabetes scores 4", () => {
    expect(run("cha2ds2vasc", { age: 72, sex: "FEMALE", hypertension: true, diabetes: true }).value).toBe(4);
  });

  test("the sex point alone does not trigger treatment (ESC 2020)", () => {
    const woman = run("cha2ds2vasc", { age: 50, sex: "FEMALE" });
    expect(woman).toMatchObject({ value: 1, category: "Low risk" });
    expect(woman.details.scoreWithoutSex).toBe(0);
  });

  test("one non-sex point means consider anticoagulation; two or more means recommended", () => {
    expect(run("cha2ds2vasc", { ...base, hypertension: true })).toMatchObject({ category: "Intermediate risk" });
    expect(run("cha2ds2vasc", { ...base, hypertension: true }).interpretation).toMatch(/should be considered/);
    expect(run("cha2ds2vasc", { age: 50, sex: "FEMALE", hypertension: true }).category).toBe("Intermediate risk");
    expect(run("cha2ds2vasc", { ...base, hypertension: true, diabetes: true })).toMatchObject({ category: "High risk" });
    expect(run("cha2ds2vasc", { ...base, hypertension: true, diabetes: true }).interpretation).toMatch(/is recommended/);
  });

  test("the maximum is 9", () => {
    const all = { age: 80, sex: "FEMALE", heartFailure: true, hypertension: true, diabetes: true, strokeTia: true, vascularDisease: true };
    expect(run("cha2ds2vasc", all).value).toBe(9);
  });
});

describe("10-year ASCVD risk (Pooled Cohort Equations)", () => {
  const base = { age: 55, totalCholesterol: 213, hdl: 50, systolicBp: 120, treatedBp: false, smoker: false, diabetes: false };
  const risk = (over) => pooledCohortRisk({ ...base, ...over }) * 100;

  test.each([
    ["FEMALE", "white", 2.1],
    ["MALE", "white", 5.3],
    ["FEMALE", "african_american", 3.0],
    ["MALE", "african_american", 6.1],
  ])("reproduces the guideline's reference case for a 55-year-old %s (%s): about %d%%", (sex, race, expected) => {
    expect(risk({ sex, race })).toBeGreaterThan(expected - 0.15);
    expect(risk({ sex, race })).toBeLessThan(expected + 0.15);
  });

  test("risk rises with age, blood pressure, smoking, diabetes and falls with HDL, in every group", () => {
    for (const sex of ["MALE", "FEMALE"]) {
      for (const race of ["white", "african_american"]) {
        const at = (over) => risk({ sex, race, ...over });
        expect(at({ age: 65 })).toBeGreaterThan(at({ age: 55 }));
        expect(at({ systolicBp: 160 })).toBeGreaterThan(at({ systolicBp: 120 }));
        expect(at({ smoker: true })).toBeGreaterThan(at({}));
        expect(at({ diabetes: true })).toBeGreaterThan(at({}));
        expect(at({ hdl: 35 })).toBeGreaterThan(at({ hdl: 70 }));
      }
    }
  });

  test("treated blood pressure carries more risk than untreated at the same reading", () => {
    expect(risk({ sex: "MALE", race: "white", systolicBp: 150, treatedBp: true })).toBeGreaterThan(
      risk({ sex: "MALE", race: "white", systolicBp: 150 }),
    );
  });

  test("'other' ethnicity uses the white equations, as the guideline directs", () => {
    expect(risk({ sex: "FEMALE", race: "other" })).toBeCloseTo(risk({ sex: "FEMALE", race: "white" }), 10);
  });

  test("results are probabilities, and the report bands them", () => {
    const low = run("ascvd-10yr", { ...base, sex: "FEMALE", race: "white" });
    expect(low.category).toMatch(/^Low risk/);
    expect(low.interpretation).toMatch(/2\.1%/);
    const high = run("ascvd-10yr", { ...base, sex: "MALE", race: "white", age: 70, smoker: true, diabetes: true, systolicBp: 170, treatedBp: true });
    expect(high.value).toBeGreaterThan(20);
    expect(high.category).toMatch(/^High risk/);
    expect(high.value).toBeLessThan(100);
    expect(high.interpretation).toMatch(/high-intensity statin/);
    const mid = run("ascvd-10yr", { ...base, sex: "MALE", race: "white", age: 62 });
    expect(mid.category).toMatch(/^(Borderline|Intermediate)/);
  });

  test("diabetes is a statin indication in its own right, so a low calculated risk never says 'not indicated'", () => {
    const lowRisk = { ...base, sex: "FEMALE", race: "white", age: 45, diabetes: true };
    const r = run("ascvd-10yr", lowRisk);
    expect(r.value).toBeLessThan(5);
    expect(r.interpretation).toMatch(/Diabetes at this age is itself an indication for at least a moderate-intensity statin/);
    expect(r.interpretation.indexOf("Diabetes at this age")).toBeLessThan(r.interpretation.indexOf("not usually indicated"));
    const without = run("ascvd-10yr", { ...lowRisk, diabetes: false });
    expect(without.interpretation).not.toMatch(/Diabetes at this age/);
  });

  test("the intermediate band says to discuss, not simply to treat", () => {
    const mid = run("ascvd-10yr", { ...base, sex: "MALE", race: "white", age: 62, totalCholesterol: 240, systolicBp: 140 });
    expect(mid.category).toMatch(/^Intermediate/);
    expect(mid.interpretation).toMatch(/after a risk discussion/);
  });

  test("states that existing disease and a very high LDL bypass the calculator", () => {
    expect(run("ascvd-10yr", { ...base, sex: "MALE", race: "white" }).notes.join(" ")).toMatch(/LDL of 190 mg\/dL or more/);
  });

  test("refuses ages and values outside the range the equations were built for", () => {
    expect(messageOf(() => run("ascvd-10yr", { ...base, sex: "MALE", race: "white", age: 39 }))).toMatch(/Age must be between 40 and 79/);
    expect(messageOf(() => run("ascvd-10yr", { ...base, sex: "MALE", race: "white", age: 80 }))).toMatch(/Age must be between 40 and 79/);
    expect(messageOf(() => run("ascvd-10yr", { ...base, sex: "MALE", race: "white", hdl: 5 }))).toMatch(/HDL cholesterol must be between/);
    expect(messageOf(() => run("ascvd-10yr", { ...base, sex: "MALE" }))).toBe("Ethnicity group is required");
  });

  test("always warns that the equations are not validated for South Asian patients", () => {
    const notes = run("ascvd-10yr", { ...base, sex: "MALE", race: "other" }).notes.join(" ");
    expect(notes).toMatch(/not validated in Pakistani/);
    expect(notes).toMatch(/South Asian ancestry/);
  });
});

describe("every result names its source and states its limits", () => {
  const cases = {
    bmi: { weightKg: 70, heightCm: 175 },
    egfr: { creatinine: 1, age: 50, sex: "MALE" },
    "cockcroft-gault": { age: 60, weightKg: 70, creatinine: 1.2, sex: "MALE" },
    curb65: { confusion: false, bun: 12, respiratoryRate: 18, systolicBp: 125, diastolicBp: 80, age: 40 },
    cha2ds2vasc: { age: 50, sex: "MALE" },
    "ascvd-10yr": { age: 55, sex: "MALE", race: "white", totalCholesterol: 200, hdl: 50, systolicBp: 120 },
  };
  test.each(Object.entries(cases))("%s", (id, input) => {
    const r = run(id, input);
    expect(r.basis).toBeTruthy();
    expect(r.notes.length).toBeGreaterThan(0);
    expect(r.interpretation).toBeTruthy();
    expect(Number.isFinite(r.value)).toBe(true);
  });
});
