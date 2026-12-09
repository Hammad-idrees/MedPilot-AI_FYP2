const { param } = require("express-validator");
const { body } = require("express-validator");
const { DANGER_SIGN_IDS } = require("../utils/severity");

const MAX_ATTACHED_LAB_REPORTS = 20;
const MAX_ANSWERS = 40;
const SYMPTOM_ID = /^[a-z_]{2,40}$/;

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
  // optional inputs for the severity assessment
  body("daysOfIllness")
    .optional({ values: "null" })
    .isInt({ min: 0, max: 365 })
    .withMessage("daysOfIllness must be a whole number of days between 0 and 365"),
  body("dangerSigns")
    .optional()
    .isArray({ max: DANGER_SIGN_IDS.length })
    .withMessage("dangerSigns must be a list"),
  body("dangerSigns.*").isIn(DANGER_SIGN_IDS).withMessage(`each danger sign must be one of: ${DANGER_SIGN_IDS.join(", ")}`),
  // where the patient is seen, for the local outbreak radar (a city key such as "islamabad")
  body("city").optional({ values: "falsy" }).isString().isLength({ max: 40 }).matches(/^[a-z]+$/i).withMessage("city must be a city key"),
  // Diagnosis 2.0 follow-up answers: { symptomId: true (yes) | false (no) }
  body("answers")
    .optional()
    .custom((value) => {
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("answers must be an object");
      const entries = Object.entries(value);
      if (entries.length > MAX_ANSWERS) throw new Error(`answers may hold at most ${MAX_ANSWERS} items`);
      for (const [key, answer] of entries) {
        if (!SYMPTOM_ID.test(key)) throw new Error("each answer key must be a symptom id");
        if (typeof answer !== "boolean") throw new Error("each answer must be true or false");
      }
      return true;
    }),
];

module.exports = {
  patientDifferentialValidator,
  runDiagnosisValidator,
};
