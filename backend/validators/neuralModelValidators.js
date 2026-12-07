const { body } = require("express-validator");

const EVIDENCE_CODE = /^E_\d{1,4}(_@_V_\d{1,4})?$/;
const MAX_ANSWERS = 60;
const SEXES = ["MALE", "FEMALE", "male", "female", "M", "F", "m", "f"];

// Only the listed fields are accepted. A name, CNIC, phone, date of birth or record id is a 400, never forwarded.
const onlyKeys = (allowed) =>
  body().custom((value) => {
    const extra = Object.keys(value || {}).filter((k) => !allowed.includes(k));
    if (extra.length) throw new Error(`Unexpected field(s): ${extra.slice(0, 5).join(", ")}`);
    return true;
  });

const RISK_RANGES = {
  age: [18, 110], bmi: [10, 80], systolicBp: [60, 260], diastolicBp: [30, 160], totalCholesterol: [60, 700], hdl: [10, 200],
  hba1c: [3, 20], fastingGlucose: [30, 800], serumGlucose: [30, 800], creatinine: [0.2, 20], urea: [1, 400], sodium: [100, 180],
  potassium: [1.5, 9], hemoglobin: [3, 22], acr: [0, 10000],
};

const neuralDiagnosisValidator = [
  onlyKeys(["age", "sex", "initialComplaint", "answers"]),
  body("age").isFloat({ min: 0, max: 120 }).withMessage("age must be a number from 0 to 120").toFloat(),
  body("sex").isIn(SEXES).withMessage("sex must be MALE or FEMALE"),
  body("initialComplaint").isString().matches(EVIDENCE_CODE).withMessage("initialComplaint must be an evidence code such as E_91"),
  body("answers")
    .optional()
    .custom((v) => {
      if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("answers must be an object of evidence code to true/false");
      const entries = Object.entries(v);
      if (entries.length > MAX_ANSWERS) throw new Error(`answers may hold at most ${MAX_ANSWERS} entries`);
      if (entries.some(([k, a]) => !EVIDENCE_CODE.test(k) || typeof a !== "boolean")) throw new Error("answers must map evidence codes to true/false");
      return true;
    }),
];

const neuralRiskValidator = [
  onlyKeys(["sex", ...Object.keys(RISK_RANGES)]),
  body("sex").optional().isIn(SEXES).withMessage("sex must be MALE or FEMALE"),
  ...Object.entries(RISK_RANGES).map(([name, [min, max]]) =>
    body(name).optional().isFloat({ min, max }).withMessage(`${name} must be a number from ${min} to ${max}`).toFloat(),
  ),
];

module.exports = { neuralDiagnosisValidator, neuralRiskValidator };
