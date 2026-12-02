const { body, param, query } = require("express-validator");

const MAX_INT = 2147483647;

const idParam = param("id").isInt({ min: 1, max: MAX_INT }).withMessage("id must be a positive integer");

// The bounds on the values themselves are enforced in utils/riskThresholds.js; this only checks the request is shaped sensibly.
const putSettingsValidator = [
  body().custom((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("The body must be a JSON object");
    return true;
  }),
  body("reason").isString().withMessage("reason is required").bail().trim().isLength({ min: 3, max: 500 }).withMessage("reason must be 3 to 500 characters"),
  body("expectedVersion").optional().isInt({ min: 0, max: MAX_INT }).withMessage("expectedVersion must be a whole number").toInt(),
];

const historyValidator = [query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("limit must be between 1 and 100").toInt()];

const proposeValidator = [
  body("condition").isString().withMessage("condition is required").bail().isIn(["diabetes", "heart", "kidney"]).withMessage("condition must be diabetes, heart or kidney"),
  body("kind").optional().isIn(["intercept", "intercept_slope"]).withMessage("kind must be intercept or intercept_slope"),
];

const activateValidator = [idParam, body("confirm").exists().withMessage("confirm is required").bail().isBoolean({ strict: true }).withMessage("confirm must be true or false")];

const retireValidator = [idParam, body("notes").optional().isString().withMessage("notes must be text").bail().isLength({ max: 500 }).withMessage("notes must be at most 500 characters")];

module.exports = { putSettingsValidator, historyValidator, proposeValidator, activateValidator, retireValidator };
