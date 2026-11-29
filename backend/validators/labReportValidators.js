const { body, param, query } = require("express-validator");

const reportIdParam = param("id").isInt({ min: 1 }).withMessage("Report id must be a positive integer");

const extractValidator = [
  body("patientId").isInt({ min: 1 }).withMessage("patientId must be a positive integer"),
];

const verifyValidator = [
  reportIdParam,
  body("patientId").optional().isInt({ min: 1 }).withMessage("patientId must be a positive integer"),
  body("metadata").optional().isObject().withMessage("metadata must be an object"),
  body("rows").isArray({ max: 200 }).withMessage("rows must be an array"),
  body("rows.*.testName").isString().trim().notEmpty().withMessage("Each row needs a test name"),
  body("rows.*.value").isString().trim().notEmpty().withMessage("Each row needs a value"),
  body("rows.*.unit").optional({ values: "null" }).isString(),
  body("rows.*.referenceRange").optional({ values: "null" }).isString(),
  body("rows.*.qualifier").optional({ values: "null" }).isIn(["<", ">", "<=", ">="]).withMessage("qualifier must be <, >, <= or >="),
  body("rows.*.source").optional({ values: "null" }).isIn(["vision", "ocr", "pdf-text"]),
  body("rows.*.crossCheck").optional({ values: "null" }).isIn(["agree", "disagree", "unchecked", "vision_only", "ocr_only"]),
  body("rows.*.ocrValue").optional({ values: "null" }).isString(),
];

const listValidator = [
  param("patientId").isInt({ min: 1 }).withMessage("Patient id must be a positive integer"),
  query("status").optional().isIn(["PENDING_REVIEW", "VERIFIED"]).withMessage("status must be PENDING_REVIEW or VERIFIED"),
];

const reportIdValidator = [reportIdParam];

module.exports = { extractValidator, verifyValidator, listValidator, reportIdValidator };
