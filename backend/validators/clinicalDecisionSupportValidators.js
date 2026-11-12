const { param } = require("express-validator");
const { body } = require("express-validator");

const MAX_ATTACHED_LAB_REPORTS = 20;

const patientDifferentialValidator = [
  param("id").isInt({ min: 1 }).withMessage("Patient id must be a positive integer"),
];

const runDiagnosisValidator = [
  body("patientId").isInt({ min: 1 }).withMessage("patientId must be a positive integer"),
  body("age")
    .optional()
    .isInt({ min: 0, max: 120 })
    .withMessage("age must be between 0 and 120"),
  body("gender")
    .optional()
    .isIn(["MALE", "FEMALE", "OTHER"])
    .withMessage("gender must be MALE, FEMALE, or OTHER"),
  body("chiefComplaint")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("chiefComplaint is required")
    .isLength({ max: 500 })
    .withMessage("chiefComplaint must be at most 500 characters"),
  body("symptoms")
    .isArray({ min: 1, max: 40 })
    .withMessage("symptoms must be a list of 1 to 40 items"),
  body("symptoms.*")
    .isString()
    .trim()
    .notEmpty()
    .withMessage("each symptom must be a non-empty string")
    .isLength({ max: 200 })
    .withMessage("each symptom must be at most 200 characters"),
  body("vitals")
    .optional()
    .isString()
    .isLength({ max: 1000 })
    .withMessage("vitals must be text of at most 1000 characters"),
  body("additionalNotes")
    .optional()
    .isString()
    .withMessage("additionalNotes must be a string")
    .isLength({ max: 4000 })
    .withMessage("additionalNotes must be at most 4000 characters"),
  // The lab reports the doctor chose to give the model: none, one or several.
  body("labReportIds")
    .optional()
    .isArray({ max: MAX_ATTACHED_LAB_REPORTS })
    .withMessage(`labReportIds must be a list of at most ${MAX_ATTACHED_LAB_REPORTS} report ids`),
  body("labReportIds.*").isInt({ min: 1 }).withMessage("each lab report id must be a positive integer"),
];

module.exports = {
  patientDifferentialValidator,
  runDiagnosisValidator,
};
