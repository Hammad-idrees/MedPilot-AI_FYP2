const { query } = require("express-validator");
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

module.exports = { searchValidator };
