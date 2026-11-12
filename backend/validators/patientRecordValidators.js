const { body } = require("express-validator");

const MAX_INT = 2147483647;
const MAX_DIFFERENTIALS = 20;
const MAX_URGENT_FLAGS = 20;
const MAX_URGENT_FLAG_LENGTH = 300;
const MAX_SCORES = 60;
const MAX_STORED_JSON_CHARS = 100_000;

const patientIdField = body("patientId").isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer");

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const optionalText = (field, max) =>
  body(field).optional({ values: "null" }).isString().withMessage(`${field} must be text`).bail().isLength({ max }).withMessage(`${field} must be at most ${max} characters`);

// The differentials come from the AI service and are stored as JSON, so their count and total size are bounded.
const saveDiagnosisValidator = [
  patientIdField,
  body("chiefComplaint").isString().withMessage("chiefComplaint is required").bail().trim().notEmpty().withMessage("chiefComplaint is required").bail().isLength({ max: 500 }).withMessage("chiefComplaint must be at most 500 characters"),
  optionalText("symptomsText", 2000),
  optionalText("vitals", 500),
  optionalText("notes", 5000),
  body("differentials")
    .optional({ values: "null" })
    .isArray({ max: MAX_DIFFERENTIALS })
    .withMessage(`differentials must be a list of at most ${MAX_DIFFERENTIALS}`)
    .bail()
    .custom((list) => list.every(isPlainObject) && JSON.stringify(list).length <= MAX_STORED_JSON_CHARS)
    .withMessage("differentials must be objects of a reasonable size"),
  body("urgentFlags")
    .optional({ values: "null" })
    .isArray({ max: MAX_URGENT_FLAGS })
    .withMessage(`urgentFlags must be a list of at most ${MAX_URGENT_FLAGS}`)
    .bail()
    .custom((list) => list.every((flag) => typeof flag === "string" && flag.length <= MAX_URGENT_FLAG_LENGTH))
    .withMessage(`urgentFlags must be text of at most ${MAX_URGENT_FLAG_LENGTH} characters each`),
];

const saveXrayValidator = [
  patientIdField,
  body("findings").isString().withMessage("findings is required").bail().trim().notEmpty().withMessage("findings is required").bail().isLength({ max: 10000 }).withMessage("findings must be at most 10000 characters"),
  optionalText("imageName", 255),
  body("pathologyScores")
    .optional({ values: "null" })
    .custom((scores) => isPlainObject(scores))
    .withMessage("pathologyScores must be an object")
    .bail()
    .custom((scores) => Object.keys(scores).length <= MAX_SCORES)
    .withMessage(`pathologyScores can hold at most ${MAX_SCORES} entries`)
    .bail()
    .custom((scores) => Object.values(scores).every((v) => typeof v === "number" && Number.isFinite(v)))
    .withMessage("every pathology score must be a number"),
];

module.exports = { saveDiagnosisValidator, saveXrayValidator };
