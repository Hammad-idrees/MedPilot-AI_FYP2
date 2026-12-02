const { body, param } = require("express-validator");
const { CALCULATORS } = require("../utils/calculators");
const { TREES } = require("../data/interviewTrees");

const MAX_INT = 2147483647;
const HEPATIC_STATUSES = ["Normal", "Mild impairment", "Moderate impairment", "Severe impairment"];
const MAX_DIAGNOSIS_LENGTH = 200;

const patientIdParam = param("patientId").isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer");

const calculatorIdParam = param("id").isIn(CALCULATORS.map((c) => c.id)).withMessage("Unknown calculator");

// The calculator checks each value against its own range; here it only has to be a plain object.
const calculatorBody = body("inputs").custom((value) => value !== null && typeof value === "object" && !Array.isArray(value)).withMessage("inputs must be an object");

// The guideline set grows with the published library, so an unknown id is answered by the service (404).
const treatmentPlanValidator = [
  patientIdParam,
  body("conditionId")
    .optional({ values: "null" })
    .isString()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .isLength({ max: 60 })
    .withMessage("Unknown conditionId"),
  body("diagnosis")
    .optional({ values: "null" })
    .isString()
    .trim()
    .isLength({ min: 2, max: MAX_DIAGNOSIS_LENGTH })
    .withMessage(`diagnosis must be 2-${MAX_DIAGNOSIS_LENGTH} characters`),
  body("isPregnant").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("isPregnant must be true or false"),
  body("hepaticStatus").optional({ values: "null" }).isIn(HEPATIC_STATUSES).withMessage("Unknown hepaticStatus"),
  body().custom((value) => {
    if (!value?.conditionId && !String(value?.diagnosis ?? "").trim()) throw new Error("Give a conditionId or a diagnosis");
    return true;
  }),
];

// Way 2 needs the diagnosis text itself: there is no guideline id to give.
const treatmentSuggestionValidator = [
  patientIdParam,
  body("diagnosis").isString().trim().isLength({ min: 2, max: MAX_DIAGNOSIS_LENGTH }).withMessage(`diagnosis must be 2-${MAX_DIAGNOSIS_LENGTH} characters`),
  body("isPregnant").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("isPregnant must be true or false"),
  body("hepaticStatus").optional({ values: "null" }).isIn(HEPATIC_STATUSES).withMessage("Unknown hepaticStatus"),
];

// The comparison covers three guidelines only; the service answers anything else with 400, and here the id is only checked for shape.
const treatmentComparisonValidator = [
  patientIdParam,
  body("conditionId")
    .isString()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .isLength({ max: 60 })
    .withMessage("conditionId must be a guideline id"),
  body("isPregnant").optional({ values: "null" }).isBoolean({ strict: true }).withMessage("isPregnant must be true or false"),
];

const patientScopedValidator = [patientIdParam];
const runCalculatorValidator = [calculatorIdParam, calculatorBody];

const interviewIdParam = param("id").isIn(TREES.map((t) => t.id)).withMessage("Unknown interview");

// Each answer is checked against its question by utils/interview.js; here it only has to be a plain object.
const interviewSummaryValidator = [
  interviewIdParam,
  body("answers").custom((value) => value !== null && typeof value === "object" && !Array.isArray(value)).withMessage("answers must be an object"),
];

const interviewIdValidator = [interviewIdParam];

module.exports = {
  interviewSummaryValidator,
  interviewIdValidator,
  treatmentPlanValidator,
  treatmentSuggestionValidator,
  treatmentComparisonValidator,
  patientScopedValidator,
  runCalculatorValidator,
};
