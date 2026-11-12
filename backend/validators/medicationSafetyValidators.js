const { body, param, query } = require("express-validator");

const HEPATIC_STATUSES = ["Normal", "Mild impairment", "Moderate impairment", "Severe impairment"];
const MAX_INT = 2147483647;
const MAX_DRUGS = 30;
const MAX_OVERRIDES = 100;

const patientIdRule = body("patientId").isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer");

// A manual GFR replaces the lab-derived clearance, so it has to be a sane single number.
const gfrRule = body("gfr")
  .optional({ values: "null" })
  .custom((v) => typeof v === "number" || (typeof v === "string" && v.trim() !== ""))
  .bail()
  .isFloat({ min: 0, max: 250 })
  .withMessage("gfr must be a number between 0 and 250");

const pregnancyRule = body("isPregnant").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("isPregnant must be true or false");

const hepaticRule = body("hepaticStatus").optional({ values: "null" }).isIn(HEPATIC_STATUSES).withMessage("Unknown hepaticStatus");

const drugNameRule = (field) =>
  body(field)
    .isString()
    .withMessage("Each drug needs a drugName")
    .bail()
    .trim()
    .notEmpty()
    .isLength({ max: 100 })
    .withMessage("drugName must be 1-100 characters");

const optionalText = (field, max) => body(field).optional({ values: "null" }).isString().isLength({ max }).withMessage(`${field} must be text up to ${max} characters`);

// Brand names the AI identified: { "Augmentin": "amoxicillin + clavulanic acid" }. The server applies an entry only to
// a drug its rules do not recognise (medicationSafetyService.applyResolution), so this can add checks, never remove them.
const aiResolutionRule = body("aiResolution")
  .optional({ values: "null" })
  .custom((value) => {
    const isPlainObject = value && typeof value === "object" && !Array.isArray(value);
    if (!isPlainObject) throw new Error("aiResolution must be an object of drug name to generic name");
    const entries = Object.entries(value);
    if (entries.length > MAX_DRUGS) throw new Error(`aiResolution can hold at most ${MAX_DRUGS} entries`);
    if (entries.some(([key, generic]) => key.length > 100 || typeof generic !== "string" || generic.length > 200)) {
      throw new Error("Each aiResolution entry must map a drug name to a generic name of up to 200 characters");
    }
    return true;
  });

const checkPrescriptionValidator = [
  patientIdRule,
  body("prescription").isArray({ min: 1, max: MAX_DRUGS }).withMessage(`prescription must contain 1-${MAX_DRUGS} drugs`),
  drugNameRule("prescription.*.drugName"),
  optionalText("prescription.*.dose", 50),
  optionalText("prescription.*.frequency", 50),
  gfrRule,
  hepaticRule,
  pregnancyRule,
  aiResolutionRule,
];

// Override reasons become part of the stored record and the PDF, so keys and values are bounded.
const overridesRule = body("overrides")
  .optional({ values: "null" })
  .custom((value) => {
    const isPlainObject = value && typeof value === "object" && !Array.isArray(value);
    if (!isPlainObject) throw new Error("overrides must be an object of flag id to reason");
    const entries = Object.entries(value);
    if (entries.length > MAX_OVERRIDES) throw new Error(`overrides can hold at most ${MAX_OVERRIDES} entries`);
    if (entries.some(([key, reason]) => key.length > 200 || typeof reason !== "string" || reason.length > 500)) {
      throw new Error("Each override reason must be text up to 500 characters");
    }
    return true;
  });

// The prescriber's tick that drugs the rules could not fully check were checked elsewhere. Only a JSON boolean is accepted.
const uncheckedAcknowledgedRule = body("uncheckedAcknowledged")
  .optional({ values: "null" })
  .isBoolean({ strict: true })
  .withMessage("uncheckedAcknowledged must be true or false");

const savePrescriptionValidator = [
  patientIdRule,
  body("drugs").isArray({ min: 1, max: MAX_DRUGS }).withMessage(`drugs must contain 1-${MAX_DRUGS} items`),
  drugNameRule("drugs.*.drugName"),
  optionalText("drugs.*.dose", 50),
  optionalText("drugs.*.route", 50),
  optionalText("drugs.*.frequency", 50),
  optionalText("drugs.*.duration", 50),
  optionalText("drugs.*.notes", 500),
  optionalText("notes", 1000),
  overridesRule,
  uncheckedAcknowledgedRule,
  gfrRule,
  hepaticRule,
  pregnancyRule,
  aiResolutionRule,
];

const prescriptionIdValidator = [
  param("id").isInt({ min: 1, max: MAX_INT }).withMessage("Prescription id must be a positive integer"),
];

const drugLabelValidator = [
  query("drug").isString().withMessage("drug is required").bail().trim().isLength({ min: 2, max: 60 }).withMessage("drug must be 2 to 60 characters"),
];

module.exports = { checkPrescriptionValidator, savePrescriptionValidator, prescriptionIdValidator, drugLabelValidator, aiDrugCheckValidator: checkPrescriptionValidator };
