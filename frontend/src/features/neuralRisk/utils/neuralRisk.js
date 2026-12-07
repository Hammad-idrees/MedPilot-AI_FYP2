// Fields and ranges mirror backend/validators/neuralModelValidators.js (the server stays the authority).
export const FIELDS = [
  { name: "age", label: "Age", unit: "years", min: 18, max: 110 },
  { name: "bmi", label: "BMI", unit: "kg/m²", min: 10, max: 80 },
  { name: "systolicBp", label: "Systolic blood pressure", unit: "mmHg", min: 60, max: 260 },
  { name: "diastolicBp", label: "Diastolic blood pressure", unit: "mmHg", min: 30, max: 160 },
  { name: "totalCholesterol", label: "Total cholesterol", unit: "mg/dL", min: 60, max: 700 },
  { name: "hdl", label: "HDL cholesterol", unit: "mg/dL", min: 10, max: 200 },
  { name: "fastingGlucose", label: "Fasting glucose", unit: "mg/dL", min: 30, max: 800 },
  { name: "serumGlucose", label: "Serum glucose", unit: "mg/dL", min: 30, max: 800 },
  { name: "hba1c", label: "HbA1c", unit: "%", min: 3, max: 20 },
  { name: "creatinine", label: "Creatinine", unit: "mg/dL", min: 0.2, max: 20 },
  { name: "urea", label: "Urea", unit: "mg/dL", min: 1, max: 400 },
  { name: "sodium", label: "Sodium", unit: "mmol/L", min: 100, max: 180 },
  { name: "potassium", label: "Potassium", unit: "mmol/L", min: 1.5, max: 9 },
  { name: "hemoglobin", label: "Hemoglobin", unit: "g/dL", min: 3, max: 22 },
  { name: "acr", label: "Urine albumin/creatinine ratio", unit: "mg/g", min: 0, max: 10000 },
];

export const HEADS = [
  { key: "diabetes", label: "Diabetes" },
  { key: "heart", label: "Heart disease" },
  { key: "kidney", label: "Chronic kidney disease" },
];

// The engine names sex "male" in inputsUsed / inputsImputed.
const FEATURE_LABELS = { ...Object.fromEntries(FIELDS.map((f) => [f.name, f.label])), male: "Sex" };
export const featureLabel = (name) => FEATURE_LABELS[name] || name;

export const emptyForm = () => ({ sex: "", ...Object.fromEntries(FIELDS.map((f) => [f.name, ""])) });

/** Per-field problems for the values typed so far; blank fields are fine (they are imputed). */
export function validateForm(form) {
  const errors = {};
  for (const f of FIELDS) {
    const raw = String(form[f.name] ?? "").trim();
    if (!raw) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < f.min || n > f.max) errors[f.name] = `${f.label} must be a number from ${f.min} to ${f.max}`;
  }
  return errors;
}

/** Request body holding only the filled measurements (and sex). Nothing else is ever added. */
export function buildBody(form) {
  const body = {};
  if (form.sex === "MALE" || form.sex === "FEMALE") body.sex = form.sex;
  for (const f of FIELDS) {
    const raw = String(form[f.name] ?? "").trim();
    if (raw) body[f.name] = Number(raw);
  }
  return body;
}

/** Plain message for a failed request, by status. */
export function describeError(error) {
  const status = error?.status;
  if (status === 401) return { title: "Signed out", message: "Your session has expired. Sign in again to run the model." };
  if (status === 403) return { title: "Not allowed", message: "Only doctors and nurses can run this research model." };
  if (status === 400 || status === 422)
    return { title: "Check the values", message: error?.message || "One or more measurements were rejected as out of range." };
  if (status === 503)
    return {
      title: "Model unavailable",
      message:
        error?.data?.message ||
        "The neural risk model is not available (its saved model files are missing or the model service is down). No score was produced.",
    };
  return { title: "Request failed", message: error?.message || "The request failed. Try again." };
}

export const formatPercent = (p) => `${(p * 100).toFixed(1)}%`;

export function describeSet(set) {
  if (!Array.isArray(set) || set.length === 0) return "empty set (the model could not commit at this confidence)";
  if (set.length === 2) return "present or absent (not decided at this confidence)";
  return set[0] === "present" ? "present" : "absent";
}
