// Diagnosis 2.0 (Phase 8): the backend calls /v2 by default, falls back to the first model when v2 is unavailable,
// checks every v2 field and the evidence review, and sends only de-identified input. Mocked database and model service.
const fixture = require("./fixtures/diagnosisModelResponse.json");

const DOCTOR = 5;
const mockPatient = {
  id: 9,
  fullName: "Ayesha Khan",
  dateOfBirth: new Date("1990-01-01"),
  gender: "FEMALE",
  bloodGroup: "B+",
  weight: 60,
  allergies: "",
  chronicDiseases: "",
  currentMedications: "",
  assignedDoctorId: DOCTOR,
};

jest.mock("../utils/prisma", () => ({
  patient: { findUnique: jest.fn(async () => mockPatient) },
  labReport: { count: jest.fn(async () => 0) },
  labResult: { findMany: jest.fn(async () => []), count: jest.fn(async () => 0) },
  vitals: { findFirst: jest.fn(async () => null) },
}));
jest.mock("../services/claudeDiagnosisService", () => ({ requestClaudeDiagnosis: jest.fn(), claudeHealth: jest.fn() }));

const { runDiagnosisForAssignedPatient, runEvidenceReview } = require("../services/clinicalDecisionSupportService");
const { sanitizeModelResponse, sanitizeReview } = require("../services/diagnosisModelService");

const V2 = {
  ...fixture.dengueCase,
  engine: "v2",
  modelVersion: "diagnosis-v2",
  answerSet: { diseases: [{ id: "dengue", label: "Dengue fever", probability: 0.91 }, { id: "BAD ID", label: "x", probability: 0.1 }], coverage: 0.9, method: "conformal" },
  nextQuestion: { symptom: "retro_orbital_pain", label: "Pain behind the eyes", text: "Does the patient have pain behind the eyes?", expectedGain: 0.42 },
  dontMiss: [{ id: "malaria", label: "Malaria", urgency: "urgent", probability: 0.05, fits: ["high fever"], ask_about: { id: "chills", label: "Chills" }, source: "data" }],
  agreement: 1,
  modelOutputs: [{ model: "xgboost", top: [{ disease: "dengue", probability: 0.9 }] }],
  context: { used: [{ item: "age", value: "35" }], notUsed: [] },
};

const REVIEW = {
  reviewed: true,
  seconds: 41.2,
  diagnosis: V2,
  review: {
    model: "modal:google/medgemma-27b-text-it",
    mode: "full",
    evidence: true,
    verified: true,
    text: "Dengue presents with fever and rash [1].",
    claims: [
      { text: "Dengue presents with fever and rash.", citations: [1], part: "disease", disease: "dengue" },
      { text: "ignored", citations: [1], part: "<script>", disease: "dengue" },
    ],
    fit: [{ id: "dengue", supports: ["skin_rash", "Not An Id"], against: [] }],
    citations: [
      { n: 1, title: "Dengue Fever", url: "https://www.ncbi.nlm.nih.gov/books/NBK430732/", disease: "dengue" },
      { n: 2, title: "Bad link", url: "javascript:alert(1)" },
    ],
    dontMiss: [],
    tests: ["NS1 antigen"],
    counts: { supported: 5, unsupported: 1, contradicted: 0, uncited: 0 },
    chapters: ["Dengue Fever"],
  },
};

const payload = { patientId: 9, age: 35, gender: "FEMALE", chiefComplaint: "Fever for 4 days", symptoms: ["high fever", "rash"], answers: { retro_orbital_pain: true } };

const realFetch = global.fetch;
let calls;
const mockEngine = (routes) => {
  calls = [];
  global.fetch = jest.fn(async (url, init) => {
    const path = new URL(url).pathname;
    calls.push({ path, body: init.body ? JSON.parse(init.body) : null });
    const answer = routes[path];
    if (answer === undefined) return { ok: false, status: 404 };
    if (answer === 503) return { ok: false, status: 503 };
    return { ok: true, status: 200, json: async () => answer };
  });
};

beforeEach(() => {
  process.env.RISK_ENGINE_URL = "http://risk.test";
});
afterEach(() => {
  global.fetch = realFetch;
  delete process.env.RISK_ENGINE_URL;
  delete process.env.DIAGNOSIS_ENGINE_VERSION;
  jest.clearAllMocks();
});

test("v2 is called by default with de-identified input only: age, sex, month and the answers", async () => {
  mockEngine({ "/v2/predict/diagnosis": V2 });
  await runDiagnosisForAssignedPatient(DOCTOR, payload);
  expect(calls.map((c) => c.path)).toEqual(["/v2/predict/diagnosis"]);
  const body = calls[0].body;
  expect(Object.keys(body).sort()).toEqual(["age", "answers", "labs", "month", "sex", "symptoms", "vitals"]);
  expect(body).toMatchObject({ age: 35, sex: "female", answers: { retro_orbital_pain: true } });
  expect(body.month).toBeGreaterThanOrEqual(1);
  for (const value of ["Ayesha", "Khan", "1990", "B+", "patientId"]) expect(JSON.stringify(body)).not.toContain(value);
});

test("the v2 fields reach the page, checked", async () => {
  mockEngine({ "/v2/predict/diagnosis": V2 });
  const { statisticalModel } = await runDiagnosisForAssignedPatient(DOCTOR, payload);
  expect(statisticalModel.engine).toBe("v2");
  expect(statisticalModel.answerSet.diseases).toEqual([{ id: "dengue", label: "Dengue fever", probability: 0.91 }]); // bad id dropped
  expect(statisticalModel.nextQuestion.symptom).toBe("retro_orbital_pain");
  expect(statisticalModel.dontMiss[0]).toMatchObject({ id: "malaria", askAbout: { id: "chills", label: "Chills" }, source: "data" });
  expect(statisticalModel.agreement).toBe(1);
  expect(statisticalModel.engineFallback).toBeUndefined();
});

test("when v2 is not loaded the first model answers, without the v2-only inputs, and the page is told", async () => {
  mockEngine({ "/v2/predict/diagnosis": 503, "/predict/diagnosis": fixture.dengueCase });
  const { statisticalModel } = await runDiagnosisForAssignedPatient(DOCTOR, payload);
  expect(calls.map((c) => c.path)).toEqual(["/v2/predict/diagnosis", "/predict/diagnosis"]);
  expect(Object.keys(calls[1].body).sort()).toEqual(["labs", "symptoms", "vitals"]);
  expect(statisticalModel).toMatchObject({ available: true, engine: "v1" });
  expect(statisticalModel.engineFallback).toMatch(/Diagnosis 2.0 was not available/);
});

test("DIAGNOSIS_ENGINE_VERSION=v1 skips v2", async () => {
  process.env.DIAGNOSIS_ENGINE_VERSION = "v1";
  mockEngine({ "/predict/diagnosis": fixture.dengueCase });
  await runDiagnosisForAssignedPatient(DOCTOR, payload);
  expect(calls.map((c) => c.path)).toEqual(["/predict/diagnosis"]);
});

test("the evidence review passes on only checked sentences, safe links and known ids", async () => {
  mockEngine({ "/v2/diagnosis/review": REVIEW });
  const out = await runEvidenceReview(DOCTOR, payload);
  expect(calls[0].path).toBe("/v2/diagnosis/review");
  expect(out).toMatchObject({ available: true, reviewed: true, seconds: 41.2, modelVersion: "diagnosis-v2" });
  expect(out.review.claims).toHaveLength(2);
  expect(out.review.claims[1].part).toBeNull();
  expect(out.review.fit[0].supports).toEqual(["skin_rash"]);
  expect(out.review.citations.map((c) => c.url)).toEqual(["https://www.ncbi.nlm.nih.gov/books/NBK430732/", null]);
  expect(out.review.counts).toEqual({ supported: 5, unsupported: 1, contradicted: 0, uncited: 0 });
});

test("the evidence review needs v2, and a failed engine is reported", async () => {
  process.env.DIAGNOSIS_ENGINE_VERSION = "v1";
  mockEngine({});
  expect(await runEvidenceReview(DOCTOR, payload)).toMatchObject({ available: false, reason: expect.stringMatching(/Diagnosis 2.0/) });
  delete process.env.DIAGNOSIS_ENGINE_VERSION;
  mockEngine({ "/v2/diagnosis/review": 503 });
  expect((await runEvidenceReview(DOCTOR, payload)).available).toBe(false);
});

test("research mode (TabPFN) is passed through checked, and is null when the engine does not send it", async () => {
  mockEngine({ "/v2/predict/diagnosis": { ...V2, researchMode: { tabpfn: true, note: null, extra: "<script>" } } });
  const on = await runDiagnosisForAssignedPatient(DOCTOR, payload);
  expect(on.statisticalModel.researchMode).toEqual({ tabpfn: true, note: null });
  mockEngine({ "/v2/predict/diagnosis": V2 });
  expect((await runDiagnosisForAssignedPatient(DOCTOR, payload)).statisticalModel.researchMode).toBeNull();
});

test("sanitisers reject wrong shapes and keep v1 answers free of v2 fields", () => {
  expect(sanitizeReview(null)).toBeNull();
  expect(sanitizeReview({ reviewed: true, diagnosis: { nope: 1 } })).toBeNull();
  expect(sanitizeReview({ reviewed: false, reason: "Nothing to review", diagnosis: V2 })).toMatchObject({ reviewed: false, review: null, reason: "Nothing to review" });
  const v1 = sanitizeModelResponse(fixture.dengueCase);
  expect(v1.engine).toBe("v1");
  expect(v1).not.toHaveProperty("answerSet");
});
