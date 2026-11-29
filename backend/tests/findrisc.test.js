const { computeFindrisc, findriscBand, computePublishedScores, withInputAges } = require("../utils/publishedScores");
const { profileChangesError, PROFILE_FIELDS } = require("../utils/riskProfile");

// Expected values were worked out by hand from the FINDRISC points table (Lindstrom and Tuomilehto, Diabetes Care 2003; revised
// 0-26 form: age, BMI, waist, daily activity, daily vegetables, blood pressure medicine, high glucose, family history), not by
// calling the code under test.

const lowRisk = (over = {}) => ({
  age: 30,
  sex: "FEMALE",
  bmi: 22,
  waistCm: 70,
  activeThirtyMinDaily: true,
  fruitVegDaily: true,
  everOnBpMedication: false,
  everHighGlucose: false,
  familyHistoryDiabetesDegree: "NONE",
  hasDiabetes: false,
  ...over,
});

describe("FINDRISC points", () => {
  test("the lowest possible answers score 0 and read as low", () => {
    const r = computeFindrisc(lowRisk());
    expect(r.status).toBe("ok");
    expect(r.value).toBe(0);
    expect(r.level).toBe("low");
    expect(r.details.tenYearRiskPercent).toBe(1);
  });

  test("worked example: man of 58, BMI 31, waist 105, inactive, no daily vegetables, on BP medicine, parent with diabetes = 3+3+4+2+1+2+0+5 = 20", () => {
    const r = computeFindrisc({
      age: 58,
      sex: "MALE",
      bmi: 31,
      waistCm: 105,
      activeThirtyMinDaily: false,
      fruitVegDaily: false,
      everOnBpMedication: true,
      everHighGlucose: false,
      familyHistoryDiabetesDegree: "FIRST_DEGREE",
      hasDiabetes: false,
    });
    expect(r.value).toBe(20);
    expect(r.details.points).toEqual({ age: 3, bmi: 3, waist: 4, activity: 2, vegetables: 1, bpMedicine: 2, highGlucose: 0, familyHistory: 5 });
    expect(r.level).toBe("high");
    expect(r.details.tenYearRiskPercent).toBe(33);
  });

  test("the highest possible answers score 26 (very high)", () => {
    const r = computeFindrisc({
      age: 70,
      sex: "MALE",
      bmi: 35,
      waistCm: 110,
      activeThirtyMinDaily: false,
      fruitVegDaily: false,
      everOnBpMedication: true,
      everHighGlucose: true,
      familyHistoryDiabetesDegree: "FIRST_DEGREE",
      hasDiabetes: false,
    });
    expect(r.value).toBe(26);
    expect(r.details.tenYearRiskPercent).toBe(50);
  });

  test("age bands change at 45, 55 and 65", () => {
    const at = (age) => computeFindrisc(lowRisk({ age })).value;
    expect([at(44), at(45), at(54), at(55), at(64), at(65)]).toEqual([0, 2, 2, 3, 3, 4]);
  });

  test("BMI bands: under 25 = 0, 25 to 30 = 1, over 30 = 3 (exactly 30 is in the middle band, as on the Finnish form)", () => {
    const at = (bmi) => computeFindrisc(lowRisk({ bmi })).value;
    expect([at(24.9), at(25), at(30), at(30.1)]).toEqual([0, 1, 1, 3]);
  });

  test("waist bands for men: under 94 = 0, 94 to 102 = 3, over 102 = 4", () => {
    const at = (waistCm) => computeFindrisc(lowRisk({ sex: "MALE", waistCm })).value;
    expect([at(93.9), at(94), at(102), at(102.1)]).toEqual([0, 3, 3, 4]);
  });

  test("waist bands for women: under 80 = 0, 80 to 88 = 3, over 88 = 4", () => {
    const at = (waistCm) => computeFindrisc(lowRisk({ sex: "FEMALE", waistCm })).value;
    expect([at(79.9), at(80), at(88), at(88.1)]).toEqual([0, 3, 3, 4]);
  });

  test("each yes/no item adds its own points: inactive 2, no daily vegetables 1, blood pressure medicine 2, high glucose 5", () => {
    expect(computeFindrisc(lowRisk({ activeThirtyMinDaily: false })).value).toBe(2);
    expect(computeFindrisc(lowRisk({ fruitVegDaily: false })).value).toBe(1);
    expect(computeFindrisc(lowRisk({ everOnBpMedication: true })).value).toBe(2);
    expect(computeFindrisc(lowRisk({ everHighGlucose: true })).value).toBe(5);
  });

  test("family history: none 0, second-degree relative 3, parent, sibling or child 5", () => {
    const at = (familyHistoryDiabetesDegree) => computeFindrisc(lowRisk({ familyHistoryDiabetesDegree })).value;
    expect([at("NONE"), at("SECOND_DEGREE"), at("FIRST_DEGREE")]).toEqual([0, 3, 5]);
  });
});

describe("FINDRISC bands and 10-year estimate", () => {
  test("band edges: 6 low 1%, 7 to 11 slightly raised 4%, 12 to 14 moderate 17%, 15 to 20 high 33%, 21 and over very high 50%", () => {
    const pct = (score) => findriscBand(score).tenYearRiskPercent;
    expect([6, 7, 11, 12, 14, 15, 20, 21, 26].map(pct)).toEqual([1, 4, 4, 17, 17, 33, 33, 50, 50]);
    expect(findriscBand(6).level).toBe("low");
    expect(findriscBand(7).level).toBe("medium");
    expect(findriscBand(14).level).toBe("medium");
    expect(findriscBand(15).level).toBe("high");
  });

  test("the result says the percentage is the Finnish published estimate and may over-state risk elsewhere", () => {
    const r = computeFindrisc(lowRisk({ everHighGlucose: true }));
    expect(r.limits).toMatch(/Finnish/);
    expect(r.limits).toMatch(/over-state|overstate/i);
    expect(r.limits).toMatch(/South Asian/);
    expect(r.source).toMatch(/Lindstr/);
    expect(r.unit).toBe("points of 26");
  });
});

describe("FINDRISC missing and inapplicable input", () => {
  test("a missing answer is listed and no score is given; nothing is assumed", () => {
    const r = computeFindrisc(lowRisk({ waistCm: null, everHighGlucose: undefined }));
    expect(r.status).toBe("insufficient_data");
    expect(r.value).toBeNull();
    expect(r.missingInputs.map((m) => m.name).sort()).toEqual(["everHighGlucose", "waistCm"]);
    expect(r.missingInputs.every((m) => m.label && m.where)).toBe(true);
  });

  test("an unrecorded BMI is missing, not zero", () => {
    const r = computeFindrisc(lowRisk({ bmi: null }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["bmi"]);
  });

  test("sex other than male or female cannot pick the waist band, so it is missing", () => {
    const r = computeFindrisc(lowRisk({ sex: "OTHER" }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["sex"]);
  });

  test("known diabetes: not applicable, because the score predicts who will develop it", () => {
    const r = computeFindrisc(lowRisk({ hasDiabetes: true }));
    expect(r.status).toBe("not_applicable");
    expect(r.reason).toMatch(/known diabetes/i);
  });

  test("under 18: not applicable", () => {
    expect(computeFindrisc(lowRisk({ age: 17 })).status).toBe("not_applicable");
  });

  test("outside the ages it was built for (35 to 64) the value is kept but a note says so", () => {
    expect(computeFindrisc(lowRisk({ age: 30 })).notes.join(" ")).toMatch(/35 to 64/);
    expect(computeFindrisc(lowRisk({ age: 70 })).notes.join(" ")).toMatch(/35 to 64/);
    expect(computeFindrisc(lowRisk({ age: 50 })).notes.join(" ")).not.toMatch(/35 to 64/);
  });

  test("known diabetes not recorded: the value is given with a note", () => {
    const r = computeFindrisc(lowRisk({ hasDiabetes: null, age: 50 }));
    expect(r.status).toBe("ok");
    expect(r.notes.join(" ")).toMatch(/known diabetes is not recorded/i);
  });
});

describe("FINDRISC reuses answers already in the profile, without guessing", () => {
  const base = lowRisk({ everOnBpMedication: undefined, familyHistoryDiabetesDegree: undefined });

  test("taking blood pressure medicine now means ever taken it (2 points)", () => {
    const r = computeFindrisc({ ...base, onBpTreatment: true, familyHistoryDiabetes: "NONE", familyHistoryDiabetesDegree: "NONE" });
    expect(r.status).toBe("ok");
    expect(r.details.points.bpMedicine).toBe(2);
  });

  test("not taking it now does not show it was never taken, so the answer is missing", () => {
    const r = computeFindrisc({ ...base, onBpTreatment: false, familyHistoryDiabetesDegree: "NONE" });
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["everOnBpMedication"]);
  });

  test("an explicit 'ever' answer wins over the current-treatment answer", () => {
    const r = computeFindrisc({ ...base, onBpTreatment: false, everOnBpMedication: true, familyHistoryDiabetesDegree: "NONE" });
    expect(r.details.points.bpMedicine).toBe(2);
  });

  test("a parent with diabetes is a first-degree relative (5 points)", () => {
    const r = computeFindrisc({ ...base, everOnBpMedication: false, familyHistoryDiabetes: "ONE_PARENT" });
    expect(r.status).toBe("ok");
    expect(r.details.points.familyHistory).toBe(5);
  });

  test("'neither parent' does not rule out a sibling or second-degree relative, so the answer is missing", () => {
    const r = computeFindrisc({ ...base, everOnBpMedication: false, familyHistoryDiabetes: "NONE" });
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["familyHistoryDiabetesDegree"]);
  });

  test("when the two family answers disagree, the higher-risk one is used", () => {
    const r = computeFindrisc({ ...base, everOnBpMedication: false, familyHistoryDiabetes: "BOTH_PARENTS", familyHistoryDiabetesDegree: "SECOND_DEGREE" });
    expect(r.details.points.familyHistory).toBe(5);
  });
});

describe("FINDRISC in the published score list and the risk profile", () => {
  test("computePublishedScores returns it after IDRS, KFRE and PCE", () => {
    const scores = computePublishedScores(lowRisk());
    expect(scores.map((s) => s.id)).toEqual(["idrs", "kfre", "pce", "findrisc"]);
  });

  test("the profile accepts the five new answers and rejects bad values", () => {
    ["familyHistoryDiabetesDegree", "everOnBpMedication", "everHighGlucose", "activeThirtyMinDaily", "fruitVegDaily"].forEach((f) =>
      expect(PROFILE_FIELDS).toContain(f),
    );
    expect(profileChangesError({ familyHistoryDiabetesDegree: "SECOND_DEGREE", everHighGlucose: true, fruitVegDaily: false })).toBeNull();
    expect(profileChangesError({ familyHistoryDiabetesDegree: "COUSIN" })).toMatch(/familyHistoryDiabetesDegree/);
    expect(profileChangesError({ everHighGlucose: "yes" })).toMatch(/everHighGlucose/);
    expect(profileChangesError({ activeThirtyMinDaily: 1 })).toMatch(/activeThirtyMinDaily/);
  });
});

describe("FINDRISC review fixes", () => {
  const base = lowRisk({ everOnBpMedication: undefined });

  test("treatment now counts as ever treated even when 'ever' was saved as No (current treatment implies past treatment)", () => {
    const r = computeFindrisc({ ...base, onBpTreatment: true, everOnBpMedication: false });
    expect(r.status).toBe("ok");
    expect(r.details.points.bpMedicine).toBe(2);
    expect(r.value).toBe(2);
  });

  test("an unknown stored choice is treated as not recorded, never as a crash or a score", () => {
    const r = computeFindrisc(lowRisk({ familyHistoryDiabetesDegree: "XX" }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["familyHistoryDiabetesDegree"]);
    expect(() => computePublishedScores(lowRisk({ familyHistoryDiabetesDegree: "XX" }))).not.toThrow();
  });

  test.each([
    ["bmi", "abc"],
    ["bmi", NaN],
    ["bmi", 0],
    ["waistCm", NaN],
    ["waistCm", 0],
    ["waistCm", "90"],
  ])("a non-number or non-positive %s (%p) is missing, not scored", (name, value) => {
    const r = computeFindrisc(lowRisk({ [name]: value }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual([name]);
  });

  test("a non-numeric age is missing, not the oldest band", () => {
    const r = computeFindrisc(lowRisk({ age: NaN }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["age"]);
  });

  test("a yes/no answer that is not true or false is missing, not 'no'", () => {
    const r = computeFindrisc(lowRisk({ everHighGlucose: "yes" }));
    expect(r.status).toBe("insufficient_data");
    expect(r.missingInputs.map((m) => m.name)).toEqual(["everHighGlucose"]);
  });

  test("a BMI built from an old weight is flagged old; a typed BMI (no date) is current", () => {
    const now = new Date("2026-11-29T00:00:00Z");
    const [score] = withInputAges([computeFindrisc(lowRisk())], { dates: { bmi: new Date("2025-01-01T00:00:00Z") } }, now);
    expect(score.stale).toBe(true);
    expect(score.staleInputs.map((i) => i.name)).toEqual(["bmi"]);
    expect(score.staleNote).toMatch(/body mass index/i);
    const [typed] = withInputAges([computeFindrisc(lowRisk())], { dates: { bmi: null } }, now);
    expect(typed.stale).toBe(false);
  });
});
