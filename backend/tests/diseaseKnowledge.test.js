const fs = require("fs");
const path = require("path");
const { DISEASE_KNOWLEDGE, MODEL_DISEASE_ALIASES, REVIEW_STATUS, matchModelDisease } = require("../data/diseaseKnowledge");
const { getGuideline } = require("../data/treatmentGuidelines");
const { describeCalculators } = require("../utils/calculators");

const VOCABULARY = path.join(__dirname, "..", "..", "ai-engine", "diagnosis_engine", "vocabulary.py");
const V2_DISEASES = path.join(__dirname, "..", "..", "ai-engine", "diagnosis_v2", "data", "diseases.py");

test("is marked as not clinically reviewed", () => {
  expect(REVIEW_STATUS.reviewed).toBe(false);
});

test("covers exactly the diseases Diagnosis 2.0 predicts, which include all of the first model's", () => {
  if (!fs.existsSync(VOCABULARY) || !fs.existsSync(V2_DISEASES)) return; // the backend image does not contain the ai-engine folder
  const v1 = [...fs.readFileSync(VOCABULARY, "utf8").matchAll(/\{"id": "([a-z_]+)", "label": "[^"]+"\}/g)].map((m) => m[1]);
  const v2 = [...fs.readFileSync(V2_DISEASES, "utf8").matchAll(/\{"id": "([a-z_]+)", "label": "[^"]+"/g)].map((m) => m[1]);
  expect(v1.length).toBe(19);
  expect(v2.length).toBe(30);
  expect(v2).toEqual(expect.arrayContaining(v1));
  expect(Object.keys(DISEASE_KNOWLEDGE).sort()).toEqual([...v2].sort());
  expect(Object.keys(MODEL_DISEASE_ALIASES).sort()).toEqual([...v2].sort());
});

test.each(Object.entries(DISEASE_KNOWLEDGE))("%s is complete, and its guideline exists or it says there is none", (id, entry) => {
  expect(entry.label).toBeTruthy();
  if (entry.guidelineId) expect(getGuideline(entry.guidelineId)).not.toBeNull();
  else expect(entry.guidelineNote).toMatch(/guideline/i);
  expect(entry.tests.length).toBeGreaterThan(0);
  for (const t of entry.tests) expect(t.test && t.why).toBeTruthy();
  expect(entry.redFlags.length).toBeGreaterThan(0);
  expect(entry.followUp).toBeTruthy();
  expect(typeof entry.notifiable).toBe("boolean");
  expect(entry.sources.length).toBeGreaterThan(0);
  const calculators = describeCalculators().map((c) => c.id);
  for (const calc of entry.relatedCalculators || []) expect(calculators).toContain(calc);
});

test.each([
  ["Enteric fever", "typhoid"],
  ["XDR typhoid", "typhoid"],
  ["Dengue haemorrhagic fever", "dengue"],
  ["Plasmodium vivax malaria", "malaria"],
  ["Pulmonary TB", "tuberculosis"],
  ["Community-acquired pneumonia", "pneumonia"],
  ["Acute hepatitis E", "viral_hepatitis"],
  ["Lower UTI", "uti"],
  ["Acute pyelonephritis", "uti"],
  ["Acute gastroenteritis", "gastroenteritis"],
  ["Viral URTI", "common_cold"],
  ["Influenza", "influenza"],
  ["Acute bronchitis", "bronchitis"],
  ["Allergic sinusitis", "allergy"],
  ["Acute rhinosinusitis", "sinusitis"],
  ["Duodenal ulcer", "peptic_ulcer"],
  ["Acid reflux", "gerd"],
  ["Varicella", "chickenpox"],
  ["Acute asthma", "asthma"],
  ["Tonsillitis", "pharyngitis"],
  ["Iron deficiency anaemia", "anaemia"],
  ["Acute STEMI", "heart_attack"],
  ["Unstable angina", "heart_attack"],
  ["Stable angina", "stable_angina"],
  ["Chronic bronchitis", "copd"],
  ["Acute otitis media", "otitis_media"],
  ["Pertussis", "whooping_cough"],
  ["Acute laryngitis", "laryngitis"],
  ["Panic disorder", "panic_attack"],
  ["Anaphylactic shock", "anaphylaxis"],
  ["Tinea corporis", "fungal_infection"],
  ["Type 2 diabetes mellitus", "diabetes"],
])("%s -> %s", (text, id) => {
  expect(matchModelDisease(text)).toBe(id);
});

test("names outside the model and junk return null", () => {
  for (const text of ["Tension headache", "Acute appendicitis", "Leptospirosis", "", null, undefined, "xyzzy"]) {
    expect([text, matchModelDisease(text)]).toEqual([text, null]);
  }
});

test("whole words only", () => {
  expect(matchModelDisease("Fluid overload")).toBeNull(); // "flu" inside "fluid"
  expect(matchModelDisease("Admission")).toBeNull(); // "mi" inside "admission"
});
