const {
  classifyBloodPressure,
  classifyGlycaemia,
  classifyLipids,
  classifyKidney,
  egfrCkdEpi2021,
  worst,
} = require("../utils/guidelines");

describe("blood pressure (ACC/AHA 2017)", () => {
  test.each([
    [{ systolic: 110, diastolic: 70 }, "low", /Normal/],
    [{ systolic: 125, diastolic: 75 }, "medium", /Elevated/],
    [{ systolic: 135, diastolic: 75 }, "medium", /Stage 1/],
    [{ systolic: 118, diastolic: 85 }, "medium", /Stage 1/],
    [{ systolic: 145, diastolic: 80 }, "high", /Stage 2/],
    [{ systolic: 125, diastolic: 95 }, "high", /Stage 2/],
    [{ systolic: 190, diastolic: 100 }, "high", /crisis/],
    [{ systolic: 150, diastolic: 125 }, "high", /crisis/],
  ])("%j is %s", (reading, category, status) => {
    const result = classifyBloodPressure(reading);
    expect(result.category).toBe(category);
    expect(result.status).toMatch(status);
  });

  test("the boundaries belong to the higher band", () => {
    expect(classifyBloodPressure({ systolic: 120, diastolic: 70 }).category).toBe("medium");
    expect(classifyBloodPressure({ systolic: 130, diastolic: 70 }).status).toMatch(/Stage 1/);
    expect(classifyBloodPressure({ systolic: 140, diastolic: 70 }).status).toMatch(/Stage 2/);
    expect(classifyBloodPressure({ systolic: 180, diastolic: 70 }).status).toMatch(/Stage 2/);
    expect(classifyBloodPressure({ systolic: 181, diastolic: 70 }).status).toMatch(/crisis/);
  });

  test("low blood pressure is never called normal", () => {
    expect(classifyBloodPressure({ systolic: 85, diastolic: 55 })).toMatchObject({ category: "medium", status: "Low blood pressure range" });
    expect(classifyBloodPressure({ systolic: 85 }).status).toBe("Low blood pressure range");
    expect(classifyBloodPressure({ diastolic: 55 }).status).toBe("Low blood pressure range");
    expect(classifyBloodPressure({ systolic: 90, diastolic: 60 }).category).toBe("low");
  });

  test("a missing number is not treated as a low one", () => {
    expect(classifyBloodPressure({ systolic: 110 }).status).toBe("Normal blood pressure");
  });

  test("a high reading wins over a low one in the other number", () => {
    expect(classifyBloodPressure({ systolic: 150, diastolic: 55 }).status).toMatch(/Stage 2/);
  });

  test("works with only one of the two numbers and refuses none", () => {
    expect(classifyBloodPressure({ systolic: 150 }).category).toBe("high");
    expect(classifyBloodPressure({ diastolic: 95 }).category).toBe("high");
    expect(classifyBloodPressure({})).toBeNull();
    expect(classifyBloodPressure({ systolic: NaN, diastolic: "x" })).toBeNull();
  });
});

describe("glycaemia (ADA)", () => {
  test("HbA1c bands", () => {
    expect(classifyGlycaemia({ hba1c: 5.4 }).category).toBe("low");
    expect(classifyGlycaemia({ hba1c: 5.7 }).status).toBe("Prediabetes range");
    expect(classifyGlycaemia({ hba1c: 6.4 }).category).toBe("medium");
    expect(classifyGlycaemia({ hba1c: 6.5 }).status).toBe("Diabetes range");
  });

  test("fasting glucose bands", () => {
    expect(classifyGlycaemia({ fastingGlucose: 99 }).category).toBe("low");
    expect(classifyGlycaemia({ fastingGlucose: 100 }).category).toBe("medium");
    expect(classifyGlycaemia({ fastingGlucose: 125 }).category).toBe("medium");
    expect(classifyGlycaemia({ fastingGlucose: 126 }).category).toBe("high");
  });

  test("a random glucose is only diagnostic at 200 or more; below that it is not called raised", () => {
    expect(classifyGlycaemia({ randomGlucose: 130 }).category).toBe("low");
    const between = classifyGlycaemia({ randomGlucose: 160 });
    expect(between.category).toBe("low");
    expect(between.detail).toMatch(/fasting glucose or HbA1c is needed/);
    expect(classifyGlycaemia({ randomGlucose: 200 }).category).toBe("high");
  });

  test("low glucose is never called normal", () => {
    expect(classifyGlycaemia({ fastingGlucose: 65 })).toMatchObject({ category: "medium", status: "Low glucose" });
    expect(classifyGlycaemia({ fastingGlucose: 50 })).toMatchObject({ category: "high", status: "Low glucose" });
    expect(classifyGlycaemia({ randomGlucose: 60 }).status).toBe("Low glucose");
    expect(classifyGlycaemia({ fastingGlucose: 70 }).category).toBe("low");
    expect(classifyGlycaemia({ fastingGlucose: 69 }).category).toBe("medium");
  });

  test("a diabetes-range result wins over a low one in the status", () => {
    expect(classifyGlycaemia({ hba1c: 7.2, fastingGlucose: 60 }).status).toBe("Diabetes range");
  });

  test("the most severe finding wins and every finding is explained", () => {
    const result = classifyGlycaemia({ hba1c: 5.5, fastingGlucose: 130 });
    expect(result.category).toBe("high");
    expect(result.detail).toMatch(/HbA1c 5.5% is normal/);
    expect(result.detail).toMatch(/Fasting glucose 130/);
  });

  test("nothing measured gives nothing", () => {
    expect(classifyGlycaemia({})).toBeNull();
    expect(classifyGlycaemia({ hba1c: undefined, fastingGlucose: null })).toBeNull();
  });
});

describe("lipids (ATP III)", () => {
  test("everything in range is within target", () => {
    const result = classifyLipids({ ldl: 90, totalCholesterol: 180, hdl: 55, triglycerides: 100, gender: "MALE" });
    expect(result).toMatchObject({ category: "low", status: "Lipids within target" });
  });

  test.each([
    [{ ldl: 135 }, "medium"],
    [{ ldl: 165 }, "high"],
    [{ ldl: 195 }, "high"],
    [{ totalCholesterol: 210 }, "medium"],
    [{ totalCholesterol: 245 }, "high"],
    [{ triglycerides: 160 }, "medium"],
    [{ triglycerides: 250 }, "high"],
  ])("%j is %s", (values, category) => {
    expect(classifyLipids({ ...values, gender: "MALE" }).category).toBe(category);
  });

  test("the HDL limit depends on sex", () => {
    expect(classifyLipids({ hdl: 45, gender: "MALE" }).category).toBe("low");
    expect(classifyLipids({ hdl: 45, gender: "FEMALE" }).category).toBe("medium");
  });

  test("no lipid values gives nothing", () => {
    expect(classifyLipids({ gender: "MALE" })).toBeNull();
  });
});

describe("kidney (CKD-EPI 2021 / KDIGO)", () => {
  test("eGFR follows the published equation", () => {
    expect(egfrCkdEpi2021({ creatinine: 1.0, age: 60, gender: "MALE" })).toBeCloseTo(86.1, 0);
    expect(egfrCkdEpi2021({ creatinine: 1.0, age: 50, gender: "FEMALE" })).toBeCloseTo(68.6, 0);
  });

  test("eGFR falls as creatinine and age rise", () => {
    const at = (creatinine, age) => egfrCkdEpi2021({ creatinine, age, gender: "MALE" });
    expect(at(1.5, 50)).toBeLessThan(at(1.0, 50));
    expect(at(1.0, 80)).toBeLessThan(at(1.0, 30));
  });

  test.each([
    [0.8, 30, "G1", "low"],
    [1.1, 50, "G2", "low"],
    [1.4, 60, "G3a", "medium"],
    [2.0, 60, "G3b", "high"],
    [4.0, 60, "G4", "high"],
    [8.0, 60, "G5", "high"],
  ])("male creatinine %p at %p is %s", (creatinine, age, stage, category) => {
    const result = classifyKidney({ creatinine, age, gender: "MALE" });
    expect(result.status).toContain(stage);
    expect(result.category).toBe(category);
  });

  test("needs creatinine, an adult age and a binary sex", () => {
    expect(classifyKidney({ creatinine: 1, age: 50, gender: "OTHER" })).toBeNull();
    expect(classifyKidney({ creatinine: 1, age: 12, gender: "MALE" })).toBeNull();
    expect(classifyKidney({ creatinine: 0, age: 50, gender: "MALE" })).toBeNull();
    expect(classifyKidney({ age: 50, gender: "MALE" })).toBeNull();
  });

  test("warns that one eGFR is not a CKD diagnosis", () => {
    expect(classifyKidney({ creatinine: 2, age: 60, gender: "MALE" }).detail).toMatch(/three months/);
  });
});

test("worst picks the most severe category", () => {
  expect(worst(["low", "high", "medium"])).toBe("high");
  expect(worst(["low", "medium"])).toBe("medium");
  expect(worst([])).toBe("low");
});
