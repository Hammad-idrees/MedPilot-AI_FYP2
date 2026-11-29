const { profileChangesError, pickProfileFields, PROFILE_FIELDS } = require("../utils/riskProfile");

describe("risk profile validation", () => {
  test("accepts a partial update, nulls and the boundary waist values", () => {
    expect(profileChangesError({ waistCm: 40 })).toBeNull();
    expect(profileChangesError({ waistCm: 200 })).toBeNull();
    expect(profileChangesError({ smokingStatus: null, hasDiabetes: false })).toBeNull();
  });

  test("rejects anything else with a message naming the field", () => {
    expect(profileChangesError(null)).toMatch(/object/);
    expect(profileChangesError([])).toMatch(/object/);
    expect(profileChangesError({})).toMatch(/at least one/);
    expect(profileChangesError({ weight: 1 })).toMatch(/Unknown risk profile fields: weight/);
    expect(profileChangesError({ waistCm: 39.9 })).toMatch(/between 40 and 200/);
    expect(profileChangesError({ waistCm: NaN })).toMatch(/number/);
    expect(profileChangesError({ smokingStatus: "never" })).toMatch(/one of NEVER, FORMER, CURRENT/);
    expect(profileChangesError({ physicalActivity: "ACTIVE" })).toMatch(/VIGOROUS, MODERATE, MILD, SEDENTARY/);
    expect(profileChangesError({ familyHistoryDiabetes: true })).toMatch(/NONE, ONE_PARENT, BOTH_PARENTS/);
    expect(profileChangesError({ onBpTreatment: 1 })).toMatch(/true or false/);
  });

  test("only profile fields survive picking", () => {
    expect(pickProfileFields({ waistCm: 90, fullName: "x", id: 3 })).toEqual({ waistCm: 90 });
    expect(PROFILE_FIELDS).toHaveLength(12);
  });
});
