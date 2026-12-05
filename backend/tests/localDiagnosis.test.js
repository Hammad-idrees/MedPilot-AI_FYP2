// "Run diagnosis" with the local statistical model, and the optional AI explanation, against a mocked database,
// model service and AI client.
const fixture = require("./fixtures/diagnosisModelResponse.json");

const DOCTOR = 5;
const mockPatient = {
  id: 9,
  fullName: "Ayesha Khan",
  dateOfBirth: new Date("1990-01-01"),
  gender: "FEMALE",
  bloodGroup: "B+",
  weight: 60,
  heightCm: 160,
  allergies: "",
  chronicDiseases: "",
  currentMedications: "",
  assignedDoctorId: DOCTOR,
};
const today = new Date();
const mockLabResults = [
  { testCode: "PLT", testName: "Platelets", value: 62, unit: "x10^3/uL", refLow: 150, refHigh: 450, flag: "LOW", labReport: { reportDate: today } },
  { testCode: "WBC", testName: "White blood cells", value: 3.1, unit: "x10^3/uL", refLow: 4, refHigh: 11, flag: "LOW", labReport: { reportDate: today } },
  { testCode: "HB", testName: "Haemoglobin", value: 13.1, unit: "g/dL", refLow: 12, refHigh: 15.5, flag: "NORMAL", labReport: { reportDate: today } },
  { testCode: "PLT", testName: "Platelets", value: 140, unit: "x10^3/uL", refLow: 150, refHigh: 450, flag: "LOW", labReport: { reportDate: new Date(Date.now() - 2 * 86400000) } },
];

jest.mock("../utils/prisma", () => ({
  patient: { findUnique: jest.fn(async () => mockPatient) },
  labReport: { count: jest.fn(async ({ where }) => where.id.in.filter((id) => [31, 32].includes(id)).length) },
  labResult: { findMany: jest.fn(async () => mockLabResults), count: jest.fn(async () => mockLabResults.length) },
  vitals: { findFirst: jest.fn(async () => ({ systolicBp: 112, diastolicBp: 70, heartRate: 96, respiratoryRate: 18, temperatureC: 38.1, spo2: 98, recordedAt: new Date() })) },
}));
jest.mock("../services/claudeDiagnosisService", () => ({
  requestClaudeDiagnosis: jest.fn(),
  claudeHealth: jest.fn(),
}));

const { runDiagnosisForAssignedPatient, runAiExplanation } = require("../services/clinicalDecisionSupportService");
const { requestClaudeDiagnosis } = require("../services/claudeDiagnosisService");

const payload = {
  patientId: 9,
  age: 35,
  gender: "FEMALE",
  chiefComplaint: "Fever for 4 days",
  symptoms: ["high fever", "pain behind the eyes", "joint pain", "rash", "no cough"],
  vitals: "Temp 102.6 F, HR 104, SpO2 97%",
  additionalNotes: "",
  labReportIds: [31, 32],
};

const realFetch = global.fetch;
let sent;
beforeEach(() => {
  process.env.RISK_ENGINE_URL = "http://risk.test";
  process.env.DIAGNOSIS_ENGINE_VERSION = "v1"; // these cases cover the first model; Diagnosis 2.0 is in diagnosisV2.test.js
  sent = null;
  global.fetch = jest.fn(async (url, init) => {
    sent = { url, body: JSON.parse(init.body), headers: init.headers };
    return { ok: true, status: 200, json: async () => fixture.dengueCase };
  });
});
afterEach(() => {
  global.fetch = realFetch;
  delete process.env.RISK_ENGINE_URL;
  delete process.env.DIAGNOSIS_PROVIDER;
  delete process.env.DIAGNOSIS_ENGINE_VERSION;
  jest.clearAllMocks();
});

describe("Run diagnosis (local statistical model, the default)", () => {
  test("every result of every selected lab report is given to the model", async () => {
    await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(sent.url).toBe("http://risk.test/predict/diagnosis");
    expect(sent.body.labs).toHaveLength(mockLabResults.length); // no cap and no "latest only" reduction
    expect(sent.body.labs.map((l) => l.code)).toEqual(["PLT", "WBC", "HB", "PLT"]);
    expect(sent.body.labs[3].daysAgo).toBe(2);
  });

  test("the typed vitals are read and win over the recorded ones; the complaint is read for symptoms", async () => {
    await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(sent.body.vitals).toEqual({ temperatureC: 39.2, heartRate: 104, spo2: 97, respiratoryRate: 18, systolicBp: 112, daysAgo: 0 });
    expect(sent.body.symptoms).toEqual(["Fever for 4 days", ...payload.symptoms]);
  });

  test("nothing that identifies the patient is sent", async () => {
    await runDiagnosisForAssignedPatient(DOCTOR, payload);
    const body = JSON.stringify(sent.body);
    for (const value of ["Ayesha", "Khan", "1990", "B+", '"patientId"', '"age"']) expect(body).not.toContain(value);
    expect(Object.keys(sent.body).sort()).toEqual(["labs", "symptoms", "vitals"]);
  });

  test("returns the model's ranked diagnoses with its probabilities and the evidence report", async () => {
    const support = await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(support.source).toBe("statistical-model");
    expect(support.model).toBe(fixture.dengueCase.modelVersion);
    expect(support.differentials[0]).toMatchObject({ diseaseId: "dengue", diagnosis: "Dengue fever", urgency: "urgent_review" });
    expect(support.differentials[0].probability).toBe(fixture.dengueCase.top[0].probability);
    expect(support.statisticalModel).toMatchObject({ available: true, status: "ok", labReportsAttached: 2, labResultsSent: 4 });
    expect(support.statisticalModel.evidence.notUsed.map((n) => n.code)).toContain("HB");
    expect(support.explainability.method).toMatch(/statistical model/);
    expect(support.explainability.inputsSent.find((i) => i.label === "Selected lab reports").value).toMatch(/2 reports, 4 results/);
  });

  test("a report that is not this patient's rejects the request before the model runs", async () => {
    await expect(runDiagnosisForAssignedPatient(DOCTOR, { ...payload, labReportIds: [31, 99] })).rejects.toThrow(/do not belong/);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("when the model service is down the page is told why, with no diagnoses", async () => {
    global.fetch = jest.fn(async () => {
      throw new Error("ECONNREFUSED");
    });
    const support = await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(support.differentials).toEqual([]);
    expect(support.statisticalModel).toEqual({ available: false, reason: "The diagnosis model service is unreachable." });
  });

  test("when the model service is not configured nothing is called", async () => {
    delete process.env.RISK_ENGINE_URL;
    const support = await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(support.statisticalModel.available).toBe(false);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  test("the AI is never called by Run diagnosis", async () => {
    await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(requestClaudeDiagnosis).not.toHaveBeenCalled();
  });
});

describe("AI explanation (on request)", () => {
  const claudeAnswer = (first) => ({
    model: "claude-sonnet-5-5",
    differentials: [
      { rank: 1, diagnosis: first, likelihood: "moderate", likelihoodBasis: "x", confidence: null, reasoning: "r", evidenceFor: [], evidenceAgainst: [], recommendedNextTests: [], urgency: "urgent_review" },
      { rank: 2, diagnosis: "Malaria", likelihood: "low", likelihoodBasis: "x", confidence: null, reasoning: "r", evidenceFor: [], evidenceAgainst: [], recommendedNextTests: [], urgency: "routine" },
    ],
    investigations: [],
    urgentFlags: [],
    treatmentGuidance: null,
    followUp: null,
    explanation: "e",
  });

  test("Claude reads the model's result, and the model's probabilities are attached unchanged", async () => {
    requestClaudeDiagnosis.mockResolvedValue(claudeAnswer("Dengue fever"));
    const out = await runAiExplanation(DOCTOR, payload);
    const caseData = requestClaudeDiagnosis.mock.calls[0][0];
    expect(caseData.statisticalModel.covered).toHaveLength(19);
    expect(caseData.statisticalModel.probabilities[0]).toEqual({ label: "Dengue fever", probability: fixture.dengueCase.top[0].probability });
    expect(out.agreement.status).toBe("agrees");
    expect(out.differentials[0]).toMatchObject({ modelDisease: "dengue", modelProbability: fixture.dengueCase.top[0].probability });
    expect(out.statisticalModelShared).toBe(true);
  });

  test("a different leading diagnosis is reported as a disagreement", async () => {
    requestClaudeDiagnosis.mockResolvedValue(claudeAnswer("Typhoid fever"));
    expect((await runAiExplanation(DOCTOR, payload)).agreement.status).toBe("disagrees");
  });

  test("still works when the model service is down, and says there is nothing to compare", async () => {
    global.fetch = jest.fn(async () => ({ ok: false, status: 500 }));
    requestClaudeDiagnosis.mockResolvedValue(claudeAnswer("Dengue fever"));
    const out = await runAiExplanation(DOCTOR, payload);
    expect(requestClaudeDiagnosis.mock.calls[0][0].statisticalModel).toBeNull();
    expect(out.agreement.status).toBe("no_model");
  });
});

describe("the older providers stay available on purpose", () => {
  test("DIAGNOSIS_PROVIDER=anthropic runs Claude alone, without the model", async () => {
    process.env.DIAGNOSIS_PROVIDER = "anthropic";
    requestClaudeDiagnosis.mockResolvedValue({
      model: "claude-sonnet-5-5",
      differentials: [{ rank: 1, diagnosis: "Dengue fever", likelihood: "moderate" }],
      investigations: [],
      urgentFlags: [],
      treatmentGuidance: null,
      followUp: null,
      explanation: "e",
    });
    const support = await runDiagnosisForAssignedPatient(DOCTOR, payload);
    expect(support.source).toBe("anthropic");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(requestClaudeDiagnosis.mock.calls[0][0].statisticalModel).toBeNull();
  });
});
