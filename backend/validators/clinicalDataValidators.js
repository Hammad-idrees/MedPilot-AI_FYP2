const { body, param, query } = require("express-validator");

const MAX_INT = 2147483647;

// express-validator validates each element of an array, so `[120, 130]` would pass isFloat.
// Only a real number or a non-empty numeric string is accepted as a scalar.
const scalarNumber = (chain) =>
  chain
    .custom((v) => typeof v === "number" || (typeof v === "string" && v.trim() !== ""))
    .withMessage("Must be a single number");

const patientIdParam = param("patientId")
  .isInt({ min: 1, max: MAX_INT })
  .withMessage("patientId must be a positive integer");

const patientIdBody = body("patientId")
  .isInt({ min: 1, max: MAX_INT })
  .withMessage("patientId must be a positive integer");

const optionalNumber = (field, min, max, label) =>
  scalarNumber(body(field).optional({ values: "null" }))
    .bail()
    .isFloat({ min, max })
    .withMessage(`${label} must be a number between ${min} and ${max}`);

const optionalInt = (field, min, max, label) =>
  scalarNumber(body(field).optional({ values: "null" }))
    .bail()
    .isInt({ min, max })
    .withMessage(`${label} must be a whole number between ${min} and ${max}`);

const recordVitalsValidator = [
  patientIdBody,
  optionalInt("systolicBp", 40, 300, "Systolic BP"),
  optionalInt("diastolicBp", 20, 200, "Diastolic BP"),
  optionalInt("heartRate", 20, 300, "Heart rate"),
  optionalInt("respiratoryRate", 4, 80, "Respiratory rate"),
  optionalNumber("temperatureC", 25, 45, "Temperature"),
  optionalInt("spo2", 30, 100, "SpO2"),
  optionalNumber("glucoseMgDl", 10, 1500, "Glucose"),
  optionalNumber("weightKg", 0.1, 700, "Weight"),
  body("recordedAt").optional().isISO8601().withMessage("recordedAt must be an ISO date"),
  body("notes").optional().isString().isLength({ max: 1000 }),
];

const createLabReportValidator = [
  patientIdBody,
  body("reportDate").optional().isISO8601().withMessage("reportDate must be an ISO date"),
  body("labName").optional().isString().isLength({ max: 200 }),
  body("notes").optional().isString().isLength({ max: 1000 }),
  body("results").isArray({ min: 1, max: 100 }).withMessage("results must be a non-empty array"),
  body("results.*.testCode")
    .isString()
    .withMessage("testCode must be a string")
    .bail()
    .trim()
    .notEmpty()
    .isLength({ max: 30 })
    .withMessage("Each result needs a testCode (max 30 characters)"),
  scalarNumber(body("results.*.value")).bail().isFloat().withMessage("Each result value must be a number"),
  body("results.*.unit").optional().isString().isLength({ max: 30 }),
  body("results.*.testName").optional().isString().isLength({ max: 120 }),
  scalarNumber(body("results.*.refLow").optional({ values: "null" })).bail().isFloat(),
  scalarNumber(body("results.*.refHigh").optional({ values: "null" })).bail().isFloat(),
];

const createVisitValidator = [
  patientIdBody,
  body("summary").isString().trim().notEmpty().isLength({ max: 4000 }).withMessage("summary is required"),
  body("plan").optional().isString().isLength({ max: 4000 }),
  body("visitDate").optional().isISO8601().withMessage("visitDate must be an ISO date"),
];

const patientScopedValidator = [patientIdParam];

const labTrendValidator = [
  patientIdParam,
  query("testCode").isString().trim().notEmpty().withMessage("testCode is required"),
];

const optionalRecordId = (field) =>
  query(field).optional().isInt({ min: 1, max: MAX_INT }).withMessage(`${field} must be a positive integer`);

const consultationNoteValidator = [
  patientIdParam,
  optionalRecordId("diagnosisId"),
  optionalRecordId("visitId"),
  optionalRecordId("prescriptionId"),
];

module.exports = {
  consultationNoteValidator,
  recordVitalsValidator,
  createLabReportValidator,
  createVisitValidator,
  patientScopedValidator,
  labTrendValidator,
};
