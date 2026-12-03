const { body, query } = require("express-validator");
const { FILTERS, MIN_QUERY, MAX_QUERY } = require("../utils/pubmed");

const searchValidator = [
  query("q")
    .isString()
    .withMessage("q is required")
    .bail()
    .trim()
    .isLength({ min: MIN_QUERY, max: MAX_QUERY })
    .withMessage(`q must be ${MIN_QUERY} to ${MAX_QUERY} characters`),
  query("filter")
    .optional()
    .isIn(["none", ...Object.keys(FILTERS)])
    .withMessage("filter must be none, reviews, trials or guidelines"),
  query("limit").optional().isInt({ min: 1, max: 20 }).withMessage("limit must be between 1 and 20"),
];

// Question for the literature answer (corrective RAG). The limits match services/literatureAnswerService.js.
const askValidator = [
  body("question")
    .isString()
    .withMessage("question is required")
    .bail()
    .trim()
    .isLength({ min: 3, max: 500 })
    .withMessage("question must be 3 to 500 characters"),
  body("allowPubmed").optional().isBoolean({ strict: true }).withMessage("allowPubmed must be true or false"),
];

module.exports = { searchValidator, askValidator };
