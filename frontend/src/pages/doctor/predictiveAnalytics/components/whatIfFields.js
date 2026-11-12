// Values worth trying. The limits match the server's, which checks them again.
export const WHAT_IF_FIELDS = [
  { key: "bmi", label: "BMI", unit: "kg/m²", min: 8, max: 90, step: 0.1 },
  { key: "systolicBp", label: "Systolic blood pressure", unit: "mmHg", min: 40, max: 300, step: 1 },
  { key: "diastolicBp", label: "Diastolic blood pressure", unit: "mmHg", min: 20, max: 200, step: 1 },
  { key: "glucose", label: "Glucose", unit: "mg/dL", min: 20, max: 1000, step: 1 },
  { key: "totalCholesterol", label: "Total cholesterol", unit: "mg/dL", min: 50, max: 800, step: 1 },
  { key: "creatinine", label: "Creatinine", unit: "mg/dL", min: 0.1, max: 30, step: 0.1 },
];

// Only the fields the doctor filled in, as numbers.
export function collectChanges(values) {
  return Object.fromEntries(
    Object.entries(values)
      .filter(([, text]) => String(text).trim() !== "" && Number.isFinite(Number(text)))
      .map(([key, text]) => [key, Number(text)]),
  );
}
