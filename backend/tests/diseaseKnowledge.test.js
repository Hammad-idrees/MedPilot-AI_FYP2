const fs = require("fs");
const path = require("path");
const { DISEASE_KNOWLEDGE, MODEL_DISEASE_ALIASES, REVIEW_STATUS, matchModelDisease } = require("../data/diseaseKnowledge");
const { getGuideline } = require("../data/treatmentGuidelines");
const { describeCalculators } = require("../utils/calculators");

const VOCABULARY = path.join(__dirname, "..", "..", "ai-engine", "diagnosis_engine", "vocabulary.py");

test("is marked as not clinically reviewed", () => {
  expect(REVIEW_STATUS.reviewed).toBe(false);
});

test("covers exactly the diseases the ai-engine model predicts", () => {
  if (!fs.existsSync(VOCABULARY)) return; // the backend image does not contain the ai-engine folder
  const ids = [...fs.readFileSync(VOCABULARY, "utf8").matchAll(/\{"id": "([a-z_]+)", "label": "[^"]+"\}/g)].map((m) => m[1]);
  expect(ids.length).toBe(19);
  expect(Object.keys(DISEASE_KNOWLEDGE).sort()).toEqual([...ids].sort());
  expect(Object.keys(MODEL_DISEASE_ALIASES).sort()).toEqual([...ids].sort());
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
  expect(matchModelDisease("Stable angina")).toBeNull(); // "tb" inside nothing, "stable" is not "tb"
});
