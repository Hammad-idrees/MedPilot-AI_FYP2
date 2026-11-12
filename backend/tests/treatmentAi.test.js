// AI in treatment recommendation. Every test injects a fake Claude client and a mocked database:
// nothing reaches the paid API or a real database.
jest.mock("../utils/prisma", () => ({ labResult: { findMany: jest.fn(async () => []) } }));
jest.mock("../services/medicationSafetyService", () => {
  const { runSafetyCheck } = jest.requireActual("../utils/medicationSafety");
  const patient = {
    id: 5,
    fullName: "Zainab Bibi",
    cnic: "35202-1111111-1",
    dateOfBirth: new Date("1970-01-01"),
    gender: "FEMALE",
    weight: 70,
    allergies: "penicillin",
    chronicDiseases: "Hypertension",
    currentMedications: "Amlodipine",
  };
  return {
    loadPatientForDoctor: jest.fn(async () => patient),
    loadCheckContext: jest.fn(async () => ({ patient, renal: { crcl: 80, source: "lab" } })),
    parseCurrentMedications: (text) => String(text || "").split(",").filter(Boolean).map((drugName) => ({ drugName: drugName.trim() })),
    checkPrescriptions: jest.fn(async (doctorId, patientId, prescriptions) => ({
      patient,
      results: prescriptions.map((prescription) =>
        runSafetyCheck({ prescription, existingMeds: [{ drugName: "Amlodipine" }], patient, renal: { crcl: 80 } }),
      ),
    })),
  };
});

const { adviseRegimen, suggestPlan, draftGuideline, FORMULARY } = require("../services/treatmentAiService");

function fakeClient(answer) {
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
}

const IDENTIFIERS = /Zainab|Bibi|35202|1111111|1970/;

const plan = {
  matched: true,
  guideline: { name: "Cellulitis" },
  regimens: [
    { id: "cellulitis-flucloxacillin", label: "Flucloxacillin", line: "first", when: "No penicillin allergy.", status: "blocked", drugs: [{ drugName: "Flucloxacillin", dose: "500 mg", frequency: "Four times daily", duration: "5 days" }], cautions: [], safety: { flags: [{ severity: "critical", message: "Penicillin allergy" }] } },
    { id: "cellulitis-penicillin-allergy", label: "Penicillin allergy", line: "alternative", when: "True allergy.", status: "clear", drugs: [{ drugName: "Clarithromycin", dose: "500 mg", frequency: "Twice daily", duration: "5 days" }], cautions: [], safety: { flags: [] } },
  ],
};

describe("way 1: AI advice between approved regimens", () => {
  test("can only choose regimen ids from the plan, and never sees identifiers", async () => {
    const client = fakeClient({ recommendedRegimenIds: ["cellulitis-penicillin-allergy"], summary: "Use clarithromycin.", regimens: [], adjustments: [], monitoringFocus: [], missingInformation: [] });
    await adviseRegimen(1, 5, plan, { client });
    const params = client.calls[0];
    expect(params.output_config.format.schema.properties.recommendedRegimenIds.items.enum).toEqual(["cellulitis-flucloxacillin", "cellulitis-penicillin-allergy"]);
    expect(params.messages[0].content).not.toMatch(IDENTIFIERS);
    expect(params.messages[0].content).toMatch(/Allergies: penicillin/);
    expect(params.messages[0].content).toMatch(/safety check: blocked/);
  });

  test("the safety check outranks the AI: a blocked regimen is never recommended", async () => {
    const client = fakeClient({
      recommendedRegimenIds: ["cellulitis-flucloxacillin"],
      summary: "Flucloxacillin.",
      regimens: [{ regimenId: "cellulitis-flucloxacillin", verdict: "recommended", reason: "first line" }],
      adjustments: [],
      monitoringFocus: [],
      missingInformation: [],
    });
    const advice = await adviseRegimen(1, 5, plan, { client });
    expect(advice.recommendedRegimenIds).toEqual([]);
    expect(advice.overriddenBySafetyCheck).toEqual(["cellulitis-flucloxacillin"]);
    expect(advice.regimens[0]).toMatchObject({ verdict: "avoid", reason: expect.stringMatching(/^Blocked by MedPilot's safety check/) });
  });

  test("refuses when there is no guideline plan", async () => {
    await expect(adviseRegimen(1, 5, { matched: false }, { client: fakeClient({}) })).rejects.toThrow(/no guideline plan/);
  });
});

describe("way 2: AI suggestion when no guideline applies", () => {
  const answer = {
    outpatientAppropriate: true,
    referral: "",
    name: "Scabies",
    summary: "Treat contacts too.",
    regimens: [
      { label: "Relief", line: "first", when: "Itch", drugs: [{ drugName: "Paracetamol", dose: "1 g", route: "Oral", frequency: "Four times daily", duration: "3 days", note: "" }], cautions: [] },
      { label: "Not allowed", line: "first", when: "x", drugs: [{ drugName: "Permethrin", dose: "5 %", route: "Topical", frequency: "Once daily", duration: "1 day", note: "" }], cautions: [] },
    ],
    notInFormulary: [{ drugName: "Permethrin 5% cream", reason: "First-line topical scabicide" }],
    nonDrug: ["Wash bedding"],
    monitoring: ["Itch at 2 weeks"],
    redFlags: ["Crusted lesions"],
    followUp: { interval: "2 weeks", note: "" },
    sources: [{ name: "WHO scabies fact sheet", year: 2023 }],
  };

  test("drug names are restricted by the schema to the drugs the safety check knows", async () => {
    const client = fakeClient(answer);
    await suggestPlan(1, 5, { diagnosis: "Scabies", client });
    const drugEnum = client.calls[0].output_config.format.schema.properties.regimens.items.properties.drugs.items.properties.drugName.enum;
    expect(drugEnum).toEqual(FORMULARY);
    expect(drugEnum).toContain("Paracetamol");
    expect(client.calls[0].messages[0].content).not.toMatch(IDENTIFIERS);
  });

  test("every regimen is safety-checked, an unknown drug is dropped, and the result is labelled as AI", async () => {
    const result = await suggestPlan(1, 5, { diagnosis: "Scabies", client: fakeClient(answer) });
    expect(result.regimens.map((r) => r.label)).toEqual(["Relief"]);
    expect(result.regimens[0]).toMatchObject({ status: expect.any(String), safety: { flags: expect.any(Array) } });
    expect(result.notInFormulary).toEqual([{ drugName: "Permethrin 5% cream", reason: "First-line topical scabicide" }]);
    expect(result.aiGenerated).toBe(true);
    expect(result.reviewStatus.label).toMatch(/AI suggestion/);
  });

  test("a referral answer is passed on", async () => {
    const result = await suggestPlan(1, 5, { diagnosis: "Pulmonary tuberculosis", client: fakeClient({ ...answer, outpatientAppropriate: false, referral: "Refer to the national TB programme." }) });
    expect(result).toMatchObject({ outpatientAppropriate: false, referral: "Refer to the national TB programme." });
  });
});

describe("way 3: AI drafts a guideline for review", () => {
  test("asks for the full guideline shape, with calculators limited to MedPilot's", async () => {
    const client = fakeClient({ name: "Malaria" });
    const { content, model } = await draftGuideline({ condition: "Uncomplicated malaria", sourceNotes: "WHO 2023", client });
    expect(content.name).toBe("Malaria");
    expect(model).toBe("claude-sonnet-5-5");
    const schema = client.calls[0].output_config.format.schema;
    expect(schema.required).toEqual(expect.arrayContaining(["regimens", "redFlags", "sources", "aliases", "excludes"]));
    expect(schema.properties.relatedCalculators.items.enum).toContain("egfr");
    expect(client.calls[0].messages[0].content).toMatch(/Source notes from the reviewer: WHO 2023/);
  });

  test("a condition name is required", async () => {
    await expect(draftGuideline({ condition: " ", client: fakeClient({}) })).rejects.toThrow(/Name the condition/);
  });
});
