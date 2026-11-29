// The measurable inputs the next-best-test analysis can reason about, with the plausible range used to re-score each one.
//
// The range is the 5th to 95th percentile of the NHANES 2011-2018 adults file the risk models were cross-checked on
// (ai-engine/data/nhanes/nhanes_adults.csv, 22,807 adults), rounded, and clamped to the model service's hard limits
// (ai-engine/risk_engine/schema.py FEATURES). Glucose uses the fasting values. It describes typical US adults, not this
// clinic and not people who are ill: a real value outside it is possible, and "cannot change the category" only ever
// means "not within this range". tests/nextBestTest.test.js recomputes the percentiles from the CSV so the numbers
// cannot drift from their source.
//
//   label    shown to the doctor
//   unit     unit of the input
//   range    [low, high] values the model is re-scored at
//   where    where the value is added in MedPilot
//   target   what the screen can link to: "lab" | "vitals" | "patient"
//   labCode  the lab test code to add, for target "lab"

const MEASURABLE_INPUTS = Object.freeze({
  systolicBp: { label: "Systolic blood pressure", unit: "mmHg", range: [100, 160], where: "Record vitals", target: "vitals" },
  diastolicBp: { label: "Diastolic blood pressure", unit: "mmHg", range: [51, 90], where: "Record vitals", target: "vitals" },
  bmi: { label: "BMI", unit: "kg/m2", range: [20, 42], where: "Record weight in vitals and the patient's height", target: "vitals" },
  glucose: { label: "Glucose", unit: "mg/dL", range: [84, 172], where: "Add a fasting or random glucose lab result (GLU_F or GLU_R)", target: "lab", labCode: "GLU_F" },
  totalCholesterol: { label: "Total cholesterol", unit: "mg/dL", range: [128, 260], where: "Add a CHOL lab result", target: "lab", labCode: "CHOL" },
  creatinine: { label: "Serum creatinine", unit: "mg/dL", range: [0.55, 1.33], where: "Add a CREAT lab result", target: "lab", labCode: "CREAT" },
  urea: { label: "Blood urea", unit: "mg/dL", range: [7, 24], where: "Add a BUN lab result", target: "lab", labCode: "BUN" },
  sodium: { label: "Sodium", unit: "mmol/L", range: [136, 143], where: "Add an NA lab result", target: "lab", labCode: "NA" },
  potassium: { label: "Potassium", unit: "mmol/L", range: [3.5, 4.6], where: "Add a K lab result", target: "lab", labCode: "K" },
  hemoglobin: { label: "Haemoglobin", unit: "g/dL", range: [11.4, 16.3], where: "Add an HB lab result", target: "lab", labCode: "HB" },
});

// Which model uses which input. This mirrors MODEL_SPECS[*].features in ai-engine/risk_engine/schema.py and is used only
// when the model service did not answer (or, for a model that could not run, to name what it is missing); when the service
// answers, its own `imputedInputs` decide.
const MODEL_INPUTS = Object.freeze({
  diabetes: ["glucose", "diastolicBp", "bmi"],
  heart: ["systolicBp", "totalCholesterol"],
  kidney: ["diastolicBp", "glucose", "urea", "creatinine", "sodium", "potassium", "hemoglobin"],
});

// Lab test codes for the inputs of the published scores that are lab results.
const PUBLISHED_LAB_CODES = Object.freeze({ creatinine: "CREAT", uacr: "UACR", totalCholesterol: "CHOL", hdl: "HDL" });

// For a care gap that asks for the same measurement as an input, the input to merge it into (one line in the answer, not two).
const CARE_GAP_INPUT = Object.freeze({
  "uacr-annual": "uacr",
  "egfr-annual": "creatinine",
  "egfr-declining-recheck": "creatinine",
});

// What to record for each care-gap rule.
const CARE_GAP_ACTION = Object.freeze({
  "hba1c-monitoring": { where: "Add an HBA1C lab result", target: "lab", labCode: "HBA1C" },
  "uacr-annual": { where: "Add a UACR lab result (mg/g)", target: "lab", labCode: "UACR" },
  "egfr-annual": { where: "Add a CREAT lab result", target: "lab", labCode: "CREAT" },
  "lipids-annual": { where: "Add an LDL lab result, or total cholesterol with HDL", target: "lab", labCode: "LDL" },
  "bp-measured": { where: "Record vitals", target: "vitals" },
  "bp-uncontrolled": { where: "Record a repeat blood pressure reading in vitals", target: "vitals" },
  "egfr-declining-recheck": { where: "Add a CREAT lab result", target: "lab", labCode: "CREAT" },
});

module.exports = { MEASURABLE_INPUTS, MODEL_INPUTS, PUBLISHED_LAB_CODES, CARE_GAP_INPUT, CARE_GAP_ACTION };
