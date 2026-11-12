const { body, param, query } = require("express-validator");
const { localToday } = require("../utils/localDay");

const MAX_INT = 2147483647;
const SOURCE_TYPES = ["alert", "diagnosis", "risk", "prescription", "visit"];
const MAX_DUE_DAYS = 365 * 2;
const DAY_MS = 24 * 60 * 60 * 1000;

const idParam = param("id").isInt({ min: 1, max: MAX_INT }).withMessage("id must be a positive integer");

const listAlertsValidator = [
  query("status").optional().isString().isIn(["open", "all"]).withMessage("status must be open or all"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("limit must be between 1 and 100"),
];

const listFollowUpsValidator = [
  query("status").optional().isString().isIn(["OPEN", "DONE", "CANCELLED", "ALL"]).withMessage("status must be OPEN, DONE, CANCELLED or ALL"),
];

const createFollowUpValidator = [
  body("patientId").isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer").toInt(),
  body("task")
    .isString()
    .withMessage("task must be text")
    .bail()
    .trim()
    .isLength({ min: 3, max: 500 })
    .withMessage("task must be between 3 and 500 characters"),
  body("dueDate")
    .isISO8601({ strict: true })
    .withMessage("dueDate must be an ISO date (YYYY-MM-DD)")
    .bail()
    .custom((value) => {
      const due = new Date(value).getTime();
      const today = localToday().getTime();
      if (due < today) throw new Error("dueDate cannot be in the past");
      if (due > today + MAX_DUE_DAYS * DAY_MS) throw new Error("dueDate is too far in the future");
      return true;
    }),
  body("sourceType").optional({ values: "null" }).isIn(SOURCE_TYPES).withMessage(`sourceType must be one of ${SOURCE_TYPES.join(", ")}`),
  body("sourceId").optional({ values: "null" }).isInt({ min: 1, max: MAX_INT }).withMessage("sourceId must be a positive integer").toInt(),
];

module.exports = { idParam, listAlertsValidator, listFollowUpsValidator, createFollowUpValidator };
