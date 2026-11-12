const { body, param } = require("express-validator");

const MAX_INT = 2147483647;

// Values the doctor may type in place of the record, with plausible limits. Age and sex always come from the patient.
// The limits are wide on purpose: a crisis-range blood pressure or kidney-failure creatinine must be enterable so the
// guideline rules can judge it, even when the model service declines to score it.
const OVERRIDE_LIMITS = {
  heightCm: [100, 230],
  bmi: [8, 90],
  systolicBp: [40, 300],
  diastolicBp: [20, 200],
  glucose: [20, 1000],
  totalCholesterol: [50, 800],
  creatinine: [0.1, 30],
  urea: [1, 500],
  sodium: [90, 190],
  potassium: [1, 10],
  hemoglobin: [2, 25],
  exerciseAngina: [0, 1],
};
const OVERRIDABLE = Object.keys(OVERRIDE_LIMITS);
const YES_NO = ["exerciseAngina"];

const patientIdParam = param("patientId").isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer");

const overrideObject = (chain) =>
  chain.custom((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("overrides must be an object");
    const unknown = Object.keys(value).filter((key) => !OVERRIDABLE.includes(key));
    if (unknown.length) throw new Error(`These values cannot be overridden: ${unknown.join(", ")}`);
    const bad = Object.entries(value).filter(([, v]) => v !== null && (typeof v !== "number" || !Number.isFinite(v)));
    if (bad.length) throw new Error(`Overrides must be numbers: ${bad.map(([k]) => k).join(", ")}`);

    Object.entries(value).forEach(([key, v]) => {
      if (v === null) return;
      const [min, max] = OVERRIDE_LIMITS[key];
      if (v < min || v > max) throw new Error(`${key} must be between ${min} and ${max}`);
      if (YES_NO.includes(key) && !Number.isInteger(v)) throw new Error(`${key} must be 0 or 1`);
    });
    return true;
  });

const overridesRule = overrideObject(body("overrides").optional({ values: "null" }));

// A scenario must change something, and every change must be a real number: null (meaning "use the record") is no change.
const changesRule = overrideObject(body("changes")).custom((value) => {
  if (Object.keys(value).length === 0) throw new Error("changes must name at least one value to change");
  if (Object.values(value).some((v) => v === null)) throw new Error("changes cannot be null");
  return true;
});

const patientScopedValidator = [patientIdParam];
const assessValidator = [patientIdParam, overridesRule];
const whatIfValidator = [patientIdParam, changesRule];

module.exports = { patientScopedValidator, assessValidator, whatIfValidator, OVERRIDABLE };
