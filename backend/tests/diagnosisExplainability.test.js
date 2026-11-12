const { describeModelInputs, COLAB_PATH } = require("../utils/diagnosisExplainability");

const base = {
  servicePath: "/predict",
  age: 54,
  gender: "MALE",
  weight: 82,
  chiefComplaint: "Chest pain",
  symptoms: ["chest pain", "sweating"],
  vitals: "BP 150/95",
  additionalNotes: "",
  chronicDiseases: "Hypertension",
  allergies: undefined,
  recorded: { labResults: 0, vitalsRecords: 0 },
};

const labels = (list) => list.map((i) => i.label);

describe("describeModelInputs", () => {
  test("lists what was sent, joining symptoms, and what was left empty", () => {
    const out = describeModelInputs(base);
    expect(out.inputsSent).toEqual(
      expect.arrayContaining([
        { label: "Age", value: "54" },
        { label: "Symptoms", value: "chest pain, sweating" },
        { label: "Chronic conditions", value: "Hypertension" },
        { label: "Chief complaint", value: "Chest pain" },
      ]),
    );
    expect(out.inputsEmpty).toEqual(expect.arrayContaining(["Allergies", "Additional notes"]));
    expect(labels(out.inputsSent)).not.toContain("Allergies");
  });

  test("always states that identifiers and records were not sent", () => {
    const text = describeModelInputs(base).notSent.join(" ");
    expect(text).toMatch(/Name, CNIC, phone number, date of birth/);
    expect(text).toMatch(/Laboratory results/);
  });

  test("the reduced Colab service does not receive the chief complaint or weight, and says so", () => {
    const out = describeModelInputs({ ...base, servicePath: COLAB_PATH });
    expect(labels(out.inputsSent)).not.toContain("Chief complaint");
    expect(labels(out.inputsSent)).not.toContain("Weight (kg)");
    expect(out.notSent.join(" ")).toMatch(/Chief complaint/);
  });

  test("points out records that exist but were not used", () => {
    const out = describeModelInputs({ ...base, recorded: { labResults: 6, vitalsRecords: 1 } });
    expect(out.recordedButNotSent).toEqual(["6 lab results on record", "1 vitals record on record"]);
    expect(describeModelInputs(base).recordedButNotSent).toEqual([]);
  });

  test("is honest about the kind of explanation and its limits", () => {
    const out = describeModelInputs(base);
    expect(out.method).toMatch(/does not expose feature weights/);
    expect(out.limitations.join(" ")).toMatch(/not a calibrated probability/);
    expect(out.limitations.join(" ")).toMatch(/Verify each one/);
  });

  test("tolerates missing optional inputs", () => {
    expect(() => describeModelInputs({ servicePath: "/predict", symptoms: [], recorded: undefined })).not.toThrow();
  });
});
