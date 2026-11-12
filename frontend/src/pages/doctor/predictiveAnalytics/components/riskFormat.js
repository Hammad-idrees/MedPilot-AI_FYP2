export const CATEGORY_META = {
  high: { label: "High", pill: "bg-red-100 text-red-700 ring-red-200", bar: "bg-red-500", border: "border-red-200" },
  medium: { label: "Medium", pill: "bg-amber-100 text-amber-800 ring-amber-200", bar: "bg-amber-400", border: "border-amber-200" },
  low: { label: "Low", pill: "bg-emerald-100 text-emerald-700 ring-emerald-200", bar: "bg-emerald-500", border: "border-emerald-200" },
  unknown: { label: "Not enough data", pill: "bg-slate-100 text-slate-600 ring-slate-200", bar: "bg-slate-300", border: "border-slate-200" },
};

const SEVERITY_RANK = { high: 0, medium: 1, low: 2, unknown: 3 };

export const bySeverity = (a, b) =>
  SEVERITY_RANK[a.category] - SEVERITY_RANK[b.category] || (b.probability ?? -1) - (a.probability ?? -1);

// Never show 0% or 100%: a model trained on a few hundred patients cannot be that certain.
export const percent = (p) => (p >= 0.995 ? ">99%" : p < 0.005 ? "<1%" : `${Math.round(p * 100)}%`);

export const SOURCE_LABEL = {
  lab: "Lab result",
  vitals: "Vitals",
  patient: "Patient record",
  derived: "Calculated",
  clinician: "Entered by you",
};

const YES_NO = [
  { value: 1, label: "Yes" },
  { value: 0, label: "No" },
];

// Inputs the doctor can correct or add. Numeric limits are enforced by the model service.
export const INPUT_FIELDS = [
  { key: "heightCm", label: "Height", unit: "cm", step: 1 },
  { key: "systolicBp", label: "Systolic BP", unit: "mmHg", step: 1 },
  { key: "diastolicBp", label: "Diastolic BP", unit: "mmHg", step: 1 },
  { key: "glucose", label: "Glucose", unit: "mg/dL", step: 1 },
  { key: "totalCholesterol", label: "Total cholesterol", unit: "mg/dL", step: 1 },
  { key: "creatinine", label: "Creatinine", unit: "mg/dL", step: 0.1 },
  { key: "urea", label: "Blood urea", unit: "mg/dL", step: 1 },
  { key: "sodium", label: "Sodium", unit: "mmol/L", step: 1 },
  { key: "potassium", label: "Potassium", unit: "mmol/L", step: 0.1 },
  { key: "hemoglobin", label: "Haemoglobin", unit: "g/dL", step: 0.1 },
  { key: "exerciseAngina", label: "Angina on exertion", options: YES_NO },
];

export function bmiPreview(weightKg, heightCm) {
  if (!weightKg || !heightCm) return null;
  return Math.round((weightKg / (heightCm / 100) ** 2) * 10) / 10;
}

export const formatDate = (value) =>
  value ? new Date(value).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";
