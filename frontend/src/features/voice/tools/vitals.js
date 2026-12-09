// The same limits as backend/validators/clinicalDataValidators.js.
export const VITAL_FIELDS = [
  { key: "systolicBp", label: "Systolic BP (mmHg)", min: 40, max: 300, whole: true },
  { key: "diastolicBp", label: "Diastolic BP (mmHg)", min: 20, max: 200, whole: true },
  { key: "heartRate", label: "Heart rate", min: 20, max: 300, whole: true },
  { key: "respiratoryRate", label: "Respiratory rate", min: 4, max: 80, whole: true },
  { key: "temperatureC", label: "Temperature (°C)", min: 25, max: 45 },
  { key: "spo2", label: "SpO2 (%)", min: 30, max: 100, whole: true },
  { key: "glucoseMgDl", label: "Glucose (mg/dL)", min: 10, max: 1500 },
  { key: "weightKg", label: "Weight (kg)", min: 0.1, max: 700 },
];

const isBlank = (value) => value == null || String(value).trim() === "";

/** @returns {{values: object, errors: string[]}} only the fields that were given, as numbers */
export function readVitals(input = {}) {
  const values = {};
  const errors = [];
  for (const { key, label, min, max, whole } of VITAL_FIELDS) {
    if (isBlank(input[key])) continue;
    const value = Number(input[key]);
    if (!Number.isFinite(value) || value < min || value > max || (whole && !Number.isInteger(value))) {
      errors.push(`${label} must be ${whole ? "a whole number" : "a number"} between ${min} and ${max}`);
    } else {
      values[key] = value;
    }
  }
  if (!errors.length && !Object.keys(values).length) errors.push("No vital signs were given");
  return { values, errors };
}

export const toCelsius = (fahrenheit) => Math.round(((Number(fahrenheit) - 32) * 50) / 9) / 10;
