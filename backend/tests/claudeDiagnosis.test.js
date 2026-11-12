// Every test here uses an injected fake client: no request ever reaches the (paid) Claude API.
const Anthropic = require("@anthropic-ai/sdk");
const {
  DIAGNOSIS_SCHEMA,
  buildCaseText,
  normaliseAnswer,
  requestClaudeDiagnosis,
  claudeHealth,
} = require("../services/claudeDiagnosisService");
const { describeClaudeInputs } = require("../utils/diagnosisExplainability");

const caseData = {
  age: 34,
  gender: "MALE",
  weightKg: 70,
  heightCm: 175,
  chronicDiseases: "Hypertension",
  allergies: "Penicillin",
  currentMedications: "Amlodipine 5mg",
  chiefComplaint: "Fever for five days",
  symptoms: ["fever", "headache", "retro-orbital pain"],
  vitals: "Temp 39.2 C, HR 104",
  additionalNotes: "Lives in Karachi",
  recordedVitals: { systolicBp: 110, diastolicBp: 70, heartRate: 104, temperatureC: 39.2, daysAgo: 0 },
  recordedLabs: [
    { testName: "Platelet Count", value: 62, unit: "10^3/uL", refLow: 150, refHigh: 400, flag: "LOW", daysAgo: 1 },
    { testName: "Hemoglobin", value: 14, unit: "g/dL", refLow: 13, refHigh: 17, flag: "NORMAL", daysAgo: 1 },
  ],
  labReportsAttached: 1,
};

const goodAnswer = {
  differentials: [
    { diagnosis: "Dengue fever", likelihood: "moderate", likelihoodBasis: "Classic picture; NS1 not yet done.", reasoning: "Fever, retro-orbital pain and thrombocytopenia.", evidenceFor: ["fever", "platelets 62"], evidenceAgainst: [], recommendedNextTests: ["NS1 antigen"], urgency: "urgent_review" },
    { diagnosis: "Malaria", likelihood: "low", likelihoodBasis: "No rigors or travel.", reasoning: "Endemic febrile illness.", evidenceFor: ["fever"], evidenceAgainst: ["no rigors"], recommendedNextTests: ["Blood smear"], urgency: "urgent_review" },
    { diagnosis: "Enteric fever", likelihood: "low", likelihoodBasis: "Only the fever fits.", reasoning: "Prolonged fever.", evidenceFor: ["fever for five days"], evidenceAgainst: [], recommendedNextTests: ["Blood culture"], urgency: "routine" },
  ],
  investigations: ["CBC with platelets", "NS1 antigen"],
  urgentFlags: ["Platelets 62: monitor for bleeding"],
  treatmentGuidance: { firstLine: "Oral fluids and paracetamol; avoid NSAIDs", notes: "Admit if warning signs" },
  followUp: "Daily platelet count",
  explanation: "Dengue is most likely.",
};

function fakeClient({ answer = goodAnswer, stopReason = "end_turn", error, stopDetails } = {}) {
  const calls = [];
  return {
    calls,
    beta: {
      messages: {
        create: jest.fn(async (params) => {
          calls.push(params);
          if (error) throw error;
          return {
            model: "claude-sonnet-5-5",
            stop_reason: stopReason,
            stop_details: stopDetails || null,
            usage: { input_tokens: 900, output_tokens: 1200 },
            content: [{ type: "text", text: typeof answer === "string" ? answer : JSON.stringify(answer) }],
          };
        }),
      },
    },
    models: { retrieve: jest.fn(async () => (error ? Promise.reject(error) : { id: "claude-sonnet-5-5" })) },
  };
}

const apiError = (status) => Anthropic.APIError.generate(status, { error: { type: "x", message: "m" } }, "m", new Headers());

describe("Claude case text", () => {
  const text = buildCaseText(caseData);

  test("carries the complaint, symptoms, measurements, medicines and allergies", () => {
    expect(text).toContain("Presenting complaint: Fever for five days");
    expect(text).toContain("Symptoms: fever; headache; retro-orbital pain");
    expect(text).toContain("34-year-old male");
    expect(text).toContain("BMI 22.9");
    expect(text).toContain("Allergies: Penicillin");
    expect(text).toContain("Current medicines: Amlodipine 5mg");
  });

  test("lab results carry value, unit, reference range, abnormal flag and age, not dates", () => {
    expect(text).toContain("Lab results from 1 lab report the doctor attached (latest value of each test):");
    expect(text).toContain("- Platelet Count: 62 10^3/uL (reference 150-400) LOW, 1 day ago");
    expect(text).toContain("- Hemoglobin: 14 g/dL (reference 13-17), 1 day ago");
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  test("says plainly when nothing is recorded", () => {
    const empty = buildCaseText({ ...caseData, recordedLabs: [], labReportsAttached: 0, recordedVitals: null, allergies: null, currentMedications: "" });
    expect(empty).toContain("Lab results: the doctor attached no lab report");
    expect(empty).toContain("Most recent recorded vitals: none in the last 30 days");
    expect(empty).toContain("Allergies: none recorded");
    expect(empty).toContain("Current medicines: none recorded");
  });

  test("names how many reports were attached, and says so when they hold no results", () => {
    expect(buildCaseText({ ...caseData, labReportsAttached: 3 })).toContain("Lab results from 3 lab reports the doctor attached");
    expect(buildCaseText({ ...caseData, recordedLabs: [], labReportsAttached: 2 })).toContain("Lab results: the attached lab reports contain no results");
  });
});

describe("requestClaudeDiagnosis", () => {
  test("asks Sonnet 5.5 for schema-constrained JSON with server-side fallback", async () => {
    const client = fakeClient();
    await requestClaudeDiagnosis(caseData, { client });
    const params = client.calls[0];
    expect(params.model).toBe("claude-sonnet-5-5");
    expect(params.output_config.format).toEqual({ type: "json_schema", schema: DIAGNOSIS_SCHEMA });
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params.thinking).toBeUndefined();
    expect(params.messages).toEqual([{ role: "user", content: buildCaseText(caseData) }]);
  });

  test("DIAGNOSIS_MODEL overrides the model", async () => {
    process.env.DIAGNOSIS_MODEL = "claude-opus-5-5";
    const client = fakeClient();
    await requestClaudeDiagnosis(caseData, { client });
    delete process.env.DIAGNOSIS_MODEL;
    expect(client.calls[0].model).toBe("claude-opus-5-5");
  });

  test("returns the ranked differential in the shape the page renders", async () => {
    const out = await requestClaudeDiagnosis(caseData, { client: fakeClient() });
    expect(out.model).toBe("claude-sonnet-5-5");
    expect(out.differentials.map((d) => [d.rank, d.diagnosis, d.likelihood, d.urgency])).toEqual([
      [1, "Dengue fever", "moderate", "urgent_review"],
      [2, "Malaria", "low", "urgent_review"],
      [3, "Enteric fever", "low", "routine"],
    ]);
    expect(out.differentials[0].likelihoodBasis).toBe("Classic picture; NS1 not yet done.");
    // the band replaces the model's percentage
    expect(out.differentials.every((d) => d.confidence === null)).toBe(true);
    expect(out.treatmentGuidance).toEqual({ firstLine: "Oral fluids and paracetamol; avoid NSAIDs", notes: "Admit if warning signs" });
    expect(out.urgentFlags).toEqual(["Platelets 62: monitor for bleeding"]);
  });

  test("a declined case is reported, never shown as an answer", async () => {
    const client = fakeClient({ stopReason: "refusal", stopDetails: { category: "general_harms" }, answer: "" });
    await expect(requestClaudeDiagnosis(caseData, { client })).rejects.toMatchObject({ statusCode: 422 });
  });

  test("a cut-off or unreadable answer is an error, not a made-up result", async () => {
    await expect(requestClaudeDiagnosis(caseData, { client: fakeClient({ stopReason: "max_tokens" }) })).rejects.toMatchObject({ statusCode: 502 });
    await expect(requestClaudeDiagnosis(caseData, { client: fakeClient({ answer: "{not json" }) })).rejects.toMatchObject({ statusCode: 502 });
    await expect(requestClaudeDiagnosis(caseData, { client: fakeClient({ answer: { ...goodAnswer, differentials: [] } }) })).rejects.toMatchObject({ statusCode: 502 });
  });

  test.each([
    [apiError(401), 502, /API key/],
    [apiError(429), 503, /busy/],
    [apiError(529), 503, /temporarily unavailable/],
    [apiError(400), 502, /rejected/],
    [new Anthropic.APIConnectionTimeoutError({ message: "t" }), 504, /too long/],
    [new Anthropic.APIConnectionError({ message: "c" }), 503, /internet/],
  ])("API failure %# becomes a clear error", async (error, status, message) => {
    await expect(requestClaudeDiagnosis(caseData, { client: fakeClient({ error }) })).rejects.toMatchObject({ statusCode: status, message: expect.stringMatching(message) });
  });

  test("without a key nothing is sent and the error says why", async () => {
    await expect(requestClaudeDiagnosis(caseData)).rejects.toMatchObject({ statusCode: 503, message: expect.stringMatching(/ANTHROPIC_API_KEY/) });
  });
});

describe("normaliseAnswer bounds the model's output", () => {
  test("fixes unknown bands and urgency, keeps at most three and drops blank entries", () => {
    const out = normaliseAnswer({
      ...goodAnswer,
      differentials: [
        { ...goodAnswer.differentials[0], likelihood: "certain", urgency: "critical" },
        { ...goodAnswer.differentials[1] },
        { ...goodAnswer.differentials[2], diagnosis: "  " },
        { ...goodAnswer.differentials[2] },
        { ...goodAnswer.differentials[2], diagnosis: "Fourth" },
      ],
      investigations: ["a", 7, "", "b"],
    });
    expect(out.differentials.map((d) => [d.diagnosis, d.likelihood, d.urgency])).toEqual([
      ["Dengue fever", "low", "routine"],
      ["Malaria", "low", "urgent_review"],
      ["Enteric fever", "low", "routine"],
    ]);
    expect(out.differentials.map((d) => d.rank)).toEqual([1, 2, 3]);
    expect(out.investigations).toEqual(["a", "b"]);
  });

  test("a lower-ranked diagnosis is never put in a higher band than the one above it", () => {
    const bands = (...likelihoods) =>
      normaliseAnswer({ ...goodAnswer, differentials: likelihoods.map((likelihood, i) => ({ ...goodAnswer.differentials[i], likelihood })) }).differentials.map((d) => d.likelihood);
    expect(bands("high", "moderate", "low")).toEqual(["high", "moderate", "low"]);
    expect(bands("moderate", "high", "low")).toEqual(["moderate", "moderate", "low"]);
    expect(bands("low", "high", "moderate")).toEqual(["low", "low", "low"]);
  });

  test("the schema asks for a band and its basis, and no percentage", () => {
    const item = DIAGNOSIS_SCHEMA.properties.differentials.items;
    expect(item.properties.likelihood.enum).toEqual(["high", "moderate", "low"]);
    expect(item.required).toEqual(expect.arrayContaining(["likelihood", "likelihoodBasis"]));
    expect(item.properties.confidence).toBeUndefined();
  });

  test("long text keeps up to 1,500 characters and is cut at a full sentence, never mid-word", () => {
    const sentence = "Withhold metformin if she is vomiting or dehydrated. ";
    const notes = sentence.repeat(40); // ~2,100 characters
    const out = normaliseAnswer({ ...goodAnswer, treatmentGuidance: { firstLine: "Paracetamol.", notes } }).treatmentGuidance.notes;
    expect(out.length).toBeLessThanOrEqual(1500);
    expect(out.length).toBeGreaterThan(1400);
    expect(out).toMatch(/dehydrated\. …$/);
    const fits = "Short and complete.";
    expect(normaliseAnswer({ ...goodAnswer, followUp: fits }).followUp).toBe(fits);
  });

  test("text with no sentence break is cut at a word", () => {
    const out = normaliseAnswer({ ...goodAnswer, followUp: "review daily ".repeat(200) }).followUp;
    expect(out.length).toBeLessThanOrEqual(1500);
    expect(out).toMatch(/(review|daily)…$/);
  });

  test("an empty treatment block becomes null", () => {
    expect(normaliseAnswer({ ...goodAnswer, treatmentGuidance: { firstLine: "", notes: " " } }).treatmentGuidance).toBeNull();
  });
});

describe("claudeHealth", () => {
  test("ok when the model is reachable with the key", async () => {
    const client = fakeClient();
    const r = await claudeHealth({ client });
    expect(r.body).toEqual({ status: "ok", provider: "anthropic", model: "claude-sonnet-5-5" });
    expect(client.models.retrieve).toHaveBeenCalledWith("claude-sonnet-5-5", {}, { timeout: 5000, maxRetries: 0 });
    expect(client.beta.messages.create).not.toHaveBeenCalled();
  });

  test("degraded when the key is rejected, offline when unreachable", async () => {
    expect((await claudeHealth({ client: fakeClient({ error: apiError(401) }) })).body).toMatchObject({ status: "degraded", detail: "API key rejected" });
    expect((await claudeHealth({ client: fakeClient({ error: new Anthropic.APIConnectionError({ message: "c" }) }) })).body).toMatchObject({ status: "offline" });
  });

  test("offline without a key", async () => {
    expect((await claudeHealth()).body).toMatchObject({ status: "offline", detail: "ANTHROPIC_API_KEY is not set" });
  });
});

describe("explanation for the Claude provider", () => {
  test("lists the recorded data it was given and what it never receives", () => {
    const e = describeClaudeInputs({ ...caseData, model: "claude-sonnet-5-5", weight: 70, labsNotSent: 3 });
    expect(e.method).toMatch(/^claude-sonnet-5-5, a general-purpose language model from Anthropic/);
    expect(e.inputsSent.find((i) => i.label === "Attached lab reports").value).toBe("1 report, 2 tests (latest value of each): Platelet Count, Hemoglobin");
    expect(e.inputsSent.find((i) => i.label === "Latest recorded vitals").value).toBe("recorded today");
    expect(e.notSent.join(" ")).toMatch(/CNIC/);
    expect(e.recordedButNotSent).toEqual(["3 other lab results on record (in reports not attached, or older values of an attached test)"]);
  });

  test("when the doctor attaches no report, the explanation says so", () => {
    const e = describeClaudeInputs({ ...caseData, model: "claude-sonnet-5-5", recordedLabs: [], labReportsAttached: 0, labsNotSent: 5 });
    expect(e.inputsEmpty).toContain("Attached lab reports");
    expect(e.recordedButNotSent).toEqual(["5 lab results on record (no lab report was attached)"]);
  });
});

test("under test the real API is never used, even when a key is present", async () => {
  process.env.ANTHROPIC_API_KEY = "sk-ant-should-never-be-used";
  try {
    await expect(requestClaudeDiagnosis(caseData)).rejects.toMatchObject({ statusCode: 503 });
    expect((await claudeHealth()).body.status).toBe("offline");
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
  }
});
