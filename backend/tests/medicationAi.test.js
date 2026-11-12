// AI help when the safety rules do not recognise a drug. Fake Claude client, mocked patient data: nothing reaches
// the paid API or a database.
const { applyResolution } = require("../services/medicationSafetyService");
const { runSafetyCheck } = require("../utils/medicationSafety");

describe("checking a drug under the generic name the AI identified", () => {
  test("an unrecognised brand is checked as its ingredients", () => {
    const { prescription, resolutions } = applyResolution(
      [{ drugName: "Amoxil", dose: "500 mg", frequency: "Twice daily" }],
      { Amoxil: "amoxicillin" },
    );
    expect(prescription[0].drugName).toBe("amoxicillin");
    expect(resolutions).toEqual([{ entered: "Amoxil", checkedAs: "amoxicillin" }]);
  });

  test("so a penicillin allergy is caught for a brand the rules did not know", () => {
    const drugs = [{ drugName: "Amoxil", dose: "500 mg", frequency: "Twice daily" }];
    const patient = { allergies: "penicillin", chronicDiseases: "" };
    const before = runSafetyCheck({ prescription: drugs, patient, renal: { crcl: 90 } });
    expect(before.flags.some((f) => f.severity === "critical")).toBe(false);
    expect(before.summary.unrecognised).toContain("amoxil");

    const { prescription } = applyResolution(drugs, { Amoxil: "amoxicillin" });
    const after = runSafetyCheck({ prescription, patient, renal: { crcl: 90 } });
    expect(after.allergyFlags.some((f) => f.severity === "critical")).toBe(true);
  });

  test("a drug the rules already know can never be renamed away from its own checks", () => {
    const { prescription, resolutions } = applyResolution([{ drugName: "Warfarin", dose: "5 mg" }], { Warfarin: "paracetamol" });
    expect(prescription[0].drugName).toBe("Warfarin");
    expect(resolutions).toEqual([]);
  });

  test("a name with no ingredient the rules know is not applied", () => {
    const { prescription } = applyResolution([{ drugName: "Zyxo" }], { Zyxo: "imaginary-ingredient" });
    expect(prescription[0].drugName).toBe("Zyxo");
  });
});

jest.mock("../services/treatmentAiService", () => ({
  patientSummary: jest.fn(async () => ({
    text: "Patient: 35-year-old female\nAllergies: penicillin\nCurrent medicines: none recorded",
  })),
}));
jest.mock("../services/medicationSafetyService", () => {
  const actual = jest.requireActual("../services/medicationSafetyService");
  return { ...actual, loadPatientForDoctor: jest.fn(async () => ({ id: 5, fullName: "Fatima Noor", cnic: "35202-1111111-1" })) };
});

describe("the AI drug check", () => {
  const { checkUnknownDrugs } = require("../services/medicationAiService");
  const fakeClient = (answer) => {
    const calls = [];
    return {
      calls,
      beta: {
        messages: {
          create: jest.fn(async (params) => {
            calls.push(params);
            return { model: "claude-sonnet-5-5", stop_reason: "end_turn", usage: {}, content: [{ type: "text", text: JSON.stringify(answer) }] };
          }),
        },
      },
    };
  };
  const payload = {
    patientId: 5,
    prescription: [
      { drugName: "Amoxil", dose: "500 mg", frequency: "Twice daily" },
      { drugName: "Paracetamol", dose: "1 g", frequency: "Four times daily" },
      { drugName: "Zyxo", dose: "10 mg", frequency: "Once daily" },
    ],
  };
  const answer = {
    drugs: [
      {
        entered: "Amoxil",
        identified: true,
        isBrand: true,
        ingredients: ["Amoxicillin"],
        confidence: "high",
        findings: [{ severity: "critical", category: "allergy", message: "Contains amoxicillin: penicillin allergy." }],
        usualAdultDose: "500 mg three times daily",
        summary: "Penicillin-containing; avoid.",
      },
      { entered: "Zyxo", identified: false, isBrand: false, ingredients: [], confidence: "low", findings: [], usualAdultDose: "", summary: "Not identified." },
    ],
  };

  test("only the drugs the rules do not know are sent, with no patient identifiers", async () => {
    const client = fakeClient(answer);
    await checkUnknownDrugs(1, payload, { client });
    const schema = client.calls[0].output_config.format.schema;
    expect(schema.properties.drugs.items.properties.entered.enum).toEqual(["Amoxil", "Zyxo"]);
    const text = client.calls[0].messages[0].content;
    expect(text).toMatch(/Drugs to check \(not recognised by MedPilot's rules\): Amoxil 500 mg Twice daily; Zyxo/);
    expect(text).toMatch(/already checked by the rules\): Paracetamol/);
    expect(text).not.toMatch(/Fatima|Noor|35202/);
  });

  test("a confident identification the rules can check is returned for the rules to use; an unknown drug keeps only the AI findings", async () => {
    const out = await checkUnknownDrugs(1, payload, { client: fakeClient(answer) });
    expect(out.aiResolution).toEqual({ Amoxil: "amoxicillin" });
    expect(out.drugs.map((d) => [d.entered, d.resolvedForRules, d.ingredientsRulesKnow])).toEqual([
      ["Amoxil", true, ["amoxicillin"]],
      ["Zyxo", false, []],
    ]);
    expect(out.drugs[0].findings[0]).toEqual({ severity: "critical", category: "allergy", message: "Contains amoxicillin: penicillin allergy." });
  });

  test("a low-confidence identification is not handed to the rules", async () => {
    const low = { drugs: [{ ...answer.drugs[0], confidence: "low" }] };
    const out = await checkUnknownDrugs(1, payload, { client: fakeClient(low) });
    expect(out.aiResolution).toEqual({});
  });

  test("when every drug is known, nothing is sent to the AI", async () => {
    const client = fakeClient(answer);
    const out = await checkUnknownDrugs(1, { patientId: 5, prescription: [{ drugName: "Paracetamol", dose: "1 g" }] }, { client });
    expect(out).toEqual({ model: null, drugs: [], aiResolution: {} });
    expect(client.calls).toHaveLength(0);
  });
});
