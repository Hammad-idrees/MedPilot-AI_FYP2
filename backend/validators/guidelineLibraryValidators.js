const { body, param } = require("express-validator");

const MAX_INT = 2147483647;

const versionIdParam = param("id").isInt({ min: 1, max: MAX_INT }).withMessage("id must be a positive integer");
const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const note = (required) => {
  const chain = body("reviewNote");
  return (required ? chain : chain.optional({ values: "null" }))
    .isString()
    .trim()
    .isLength({ min: required ? 5 : 0, max: 2000 })
    .withMessage(required ? "Give a reason of 5-2000 characters" : "reviewNote must be at most 2000 characters");
};

const draftValidator = [
  body("condition").isString().trim().isLength({ min: 3, max: 160 }).withMessage("condition must be 3-160 characters"),
  body("sourceNotes").optional({ values: "null" }).isString().isLength({ max: 4000 }).withMessage("sourceNotes must be at most 4000 characters"),
];

const reviseValidator = [param("slug").matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/).isLength({ max: 60 }).withMessage("Unknown guideline")];

// The content is normalised and checked field by field by utils/guidelineValidation.js; here it only has to be an object of a sane size.
const updateValidator = [
  versionIdParam,
  body("content").custom((value) => isPlainObject(value) && JSON.stringify(value).length <= 60_000).withMessage("content must be an object of a reasonable size"),
];

const approveValidator = [
  versionIdParam,
  note(false),
  body("acknowledgeWarnings").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("acknowledgeWarnings must be true or false"),
  body("reviewDueMonths").optional({ values: "null" }).isInt({ min: 1, max: 36 }).toInt().withMessage("reviewDueMonths must be 1-36"),
];

const reasonValidator = [versionIdParam, note(true)];

module.exports = { versionIdValidator: [versionIdParam], draftValidator, reviseValidator, updateValidator, approveValidator, reasonValidator };
