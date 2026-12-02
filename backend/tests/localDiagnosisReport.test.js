// The local statistical model's answer, the backend's whitelist of it, and the report built from it.
// The fixture is a real response from the trained ai-engine model (tests/fixtures/diagnosisModelResponse.json).
const fixture = require("./fixtures/diagnosisModelResponse.json");
const { sanitizeModelResponse } = require("../services/diagnosisModelService");
const { buildLocalReport, compareWithModel, urgencyFor, measuredRedFlags, pctText } = require("../utils/localDiagnosisReport");

const model = sanitizeModelResponse(fixture.dengueCase);
const context = {
  vitals: { temperatureC: 39.2, heartRate: 104, spo2: 97 },
  labs: [
    { testCode: "PLT", testName: "Platelets", value: 62, unit: "x10^3/uL", flag: "LOW" },
    { testCode: "WBC", testName: "White blood cells", value: 3.1, unit: "x10^3/uL", flag: "LOW" },
  ],
};

describe("sanitizeModelResponse", () => {
  test("accepts the real model answer and keeps what the report needs", () => {
    expect(model.status).toBe("ok");
    expect(model.top[0].disease).toBe("dengue");
    expect(model.probabilities).toHaveLength(19);
    expect(model.symptoms.negated.map((s) => s.id)).toEqual(["cough"]);
    expect(model.evidence.used.map((u) => u.code)).toEqual(expect.arrayContaining(["PLT", "WBC"]));
    expect(model.evidence.notUsed.map((u) => u.code)).toContain("HB");
  });

  test("rejects a wrong shape and drops unknown or malformed fields", () => {
    expect(sanitizeModelResponse(null)).toBeNull();
    expect(sanitizeModelResponse({ status: "ok" })).toBeNull();
    expect(sanitizeModelResponse({ ...fixture.dengueCase, status: "maybe" })).toBeNull();
    const dirty = sanitizeModelResponse({
      ...fixture.dengueCase,
      injected: "<script>",
      probabilities: [{ disease: "dengue", label: "Dengue", probability: 7 }, { disease: "Bad Id!", probability: 0.1 }, "x"],
    });
    expect(dirty.injected).toBeUndefined();
    expect(dirty.probabilities).toEqual([{ disease: "dengue", label: "Dengue", probability: 1 }]); // clamped to [0, 1]
  });
});

describe("buildLocalReport", () => {
  const report = buildLocalReport(model, context);

  test("ranks the model's diseases with its probabilities, unchanged", () => {
    expect(report.differentials.map((d) => d.diseaseId)).toEqual(model.top.map((t) => t.disease));
    const top = report.differentials[0];
    expect(top).toMatchObject({ rank: 1, diagnosis: "Dengue fever", source: "statistical-model", probability: model.top[0].probability, likelihood: null });
    expect(top.confidence).toBeCloseTo(model.top[0].probability * 100, 1);
  });

  test("explains each diagnosis from the model's own factors and links the knowledge base", () => {
    const top = report.differentials[0];
    expect(top.evidenceFor.join(" ")).toMatch(/Platelets below 100/);
    // symptoms are explained by their odds ratio, which stays meaningful when the probability is near 100%
    expect(top.evidenceFor.join(" ")).toMatch(/Pain behind the eyes \(odds x\d+(\.\d)?\)/);
    expect(top.evidenceAgainst.join(" ")).toMatch(/Fast heart rate .*\(odds x0\.\d\)/);
    expect(top.reasoning).toMatch(/raise it most/);
    expect(top.recommendedNextTests.join(" ")).toMatch(/NS1/);
    expect(top.guidelineId).toBe("dengue-fever");
    expect(top.redFlags.length).toBeGreaterThan(0);
    expect(top.likelihoodBasis).toMatch(/statistical model/);
  });

  test("dengue with platelets under 100 needs urgent review, and its red flags are raised", () => {
    expect(report.differentials[0].urgency).toBe("urgent_review");
    expect(report.urgentFlags.join(" ")).toMatch(/Warning signs/);
    expect(report.followUp).toMatch(/notifiable/);
    expect(report.investigations.length).toBeGreaterThan(0);
    expect(report.contentReview.reviewed).toBe(false);
  });

  test("a disease the model rates under 5% gets no urgency badge, unless the vitals show shock", () => {
    const unlikely = { ...model, top: [model.top[0], { ...model.top[1], disease: "pneumonia", label: "Pneumonia", probability: 0.002 }] };
    expect(buildLocalReport(unlikely, context).differentials[1].urgency).toBe("routine");
    const shocked = buildLocalReport(unlikely, { ...context, vitals: { systolicBp: 80 } });
    expect(shocked.differentials[1].urgency).toBe("emergency");
  });

  test("too few symptoms gives no differential and says why", () => {
    const few = sanitizeModelResponse(fixture.insufficient);
    const r = buildLocalReport(few, { vitals: null, labs: [] });
    expect(few.status).toBe("insufficient_symptoms");
    expect(r.differentials).toEqual([]);
    expect(r.explanation).toMatch(/Fewer than 2 symptoms/);
  });
});

describe("urgency and measured red flags", () => {
  test.each([
    ["pneumonia", { vitals: { spo2: 90 } }, "emergency"],
    ["pneumonia", { vitals: { spo2: 97, respiratoryRate: 18 } }, "urgent_review"],
    ["dengue", { labs: [{ testCode: "PLT", value: 15 }] }, "emergency"],
    ["dengue", { labs: [{ testCode: "PLT", value: 250 }] }, "routine"],
    ["typhoid", {}, "urgent_review"],
    ["common_cold", { vitals: { systolicBp: 82 } }, "emergency"],
    ["common_cold", {}, "routine"],
  ])("%s %j -> %s", (disease, ctx, expected) => {
    expect(urgencyFor(disease, ctx)).toBe(expected);
  });

  test("critical values become red flags whatever the diagnosis", () => {
    const flags = measuredRedFlags({
      vitals: { systolicBp: 85, spo2: 89, respiratoryRate: 32, temperatureC: 40.5 },
      labs: [{ testName: "Platelets", value: 12, unit: "x10^3/uL", flag: "CRITICAL_LOW" }],
    });
    expect(flags).toHaveLength(5);
    expect(flags.join(" ")).toMatch(/Platelets 12 x10\^3\/uL is critically low/);
  });
});

describe("compareWithModel", () => {
  const ai = (...names) => names.map((diagnosis, i) => ({ rank: i + 1, diagnosis }));

  test("agrees when the AI's leading diagnosis names the model's leading disease", () => {
    const r = compareWithModel(ai("Dengue haemorrhagic fever", "Malaria"), model);
    expect(r.agreement.status).toBe("agrees");
    expect(r.differentials[0]).toMatchObject({ modelDisease: "dengue", modelProbability: model.top[0].probability });
    expect(r.differentials[1].modelDisease).toBe("malaria");
  });

  test("disagrees, or is outside the model, with both answers stated", () => {
    expect(compareWithModel(ai("Enteric fever"), model).agreement.status).toBe("disagrees");
    const outside = compareWithModel(ai("Chikungunya"), model);
    expect(outside.agreement.status).toBe("outside_model");
    expect(outside.differentials[0]).toMatchObject({ modelDisease: null, modelProbability: null });
    expect(compareWithModel(ai("Dengue"), null).agreement.status).toBe("no_model");
  });
});

test("a model probability is never written as certain", () => {
  expect(pctText(0.9999)).toBe(">99%");
  expect(pctText(0.001)).toBe("<1%");
  expect(pctText(0.7234)).toBe("72.3%");
});
