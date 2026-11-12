const { ageBand, yearMonth, pseudonym, deidentifyPatient } = require("../utils/deidentify");

describe("ageBand", () => {
  test.each([
    [0, "0-4"],
    [4, "0-4"],
    [5, "5-9"],
    [37, "35-39"],
    [89, "85-89"],
    [90, "90+"],
    [104, "90+"],
  ])("%d -> %s", (age, band) => expect(ageBand(age)).toBe(band));

  test("returns null for impossible ages", () => {
    expect(ageBand(-1)).toBeNull();
    expect(ageBand(NaN)).toBeNull();
    expect(ageBand(undefined)).toBeNull();
  });
});

describe("yearMonth", () => {
  test("keeps only year and month", () => {
    expect(yearMonth("2026-03-17T10:30:00Z")).toBe("2026-03");
    expect(yearMonth("not a date")).toBeNull();
  });
});

describe("pseudonym", () => {
  test("is stable, short and not the id", () => {
    expect(pseudonym(7)).toBe(pseudonym(7));
    expect(pseudonym(7)).not.toBe(pseudonym(8));
    expect(pseudonym(7)).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe("deidentifyPatient", () => {
  const input = {
    patient: { id: 42, gender: "FEMALE", fullName: "Should Not Appear", cnic: "35202-1111111-1", phoneNumber: "0300-1" },
    ageYears: 41,
    vitals: [{ recordedAt: "2026-02-10T08:00:00Z", systolicBp: 130, heartRate: 70, notes: "anxious, lives near X", patientId: 42 }],
    labReports: [
      {
        reportDate: "2026-02-11T00:00:00Z",
        labName: "Some Lab",
        notes: "free text",
        results: [{ testCode: "HB", testName: "Haemoglobin", value: 11.2, unit: "g/dL", flag: "LOW", id: 9 }],
      },
    ],
    riskAssessments: [
      {
        createdAt: "2026-02-12T00:00:00Z",
        topCategory: "medium",
        modelVersion: "v1",
        results: JSON.stringify({ conditions: [{ key: "diabetes", label: "Diabetes", category: "medium", probability: 0.31, drivers: ["secret"] }] }),
      },
    ],
  };

  const out = deidentifyPatient(input);

  test("keeps clinical values, coarsened", () => {
    expect(out).toMatchObject({ sex: "FEMALE", ageBand: "40-44" });
    expect(out.vitals[0]).toEqual({ month: "2026-02", systolicBp: 130, heartRate: 70 });
    expect(out.labs[0]).toEqual({ month: "2026-02", testCode: "HB", value: 11.2, unit: "g/dL", flag: "LOW" });
    expect(out.riskAssessments[0].conditions).toEqual([{ key: "diabetes", category: "medium", probability: 0.31 }]);
  });

  test("drops identifiers, free text and system ids", () => {
    const text = JSON.stringify(out);
    for (const leaked of ["Should Not Appear", "35202", "0300", "anxious", "Some Lab", "free text", "secret", "Haemoglobin"]) {
      expect(text).not.toContain(leaked);
    }
    expect(text).not.toMatch(/"(patientId|id)":/);
    expect(out.subjectId).toBe(pseudonym(42));
  });

  test("survives corrupt stored risk JSON", () => {
    const corrupt = deidentifyPatient({ ...input, riskAssessments: [{ ...input.riskAssessments[0], results: "{oops" }] });
    expect(corrupt.riskAssessments[0].conditions).toEqual([]);
  });
});
