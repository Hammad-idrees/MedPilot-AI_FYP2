const { query } = require("express-validator");

const MAX_INT = 2147483647;
const ACTIONS = ["READ", "WRITE", "DENIED", "LOGIN_SUCCESS", "LOGIN_FAILED", "LOGIN_LOCKED"];

const listAuditLogsValidator = [
  query("userId").optional().isInt({ min: 1, max: MAX_INT }).withMessage("userId must be a positive integer"),
  query("patientId").optional().isInt({ min: 1, max: MAX_INT }).withMessage("patientId must be a positive integer"),
  query("action").optional().isIn(ACTIONS).withMessage(`action must be one of ${ACTIONS.join(", ")}`),
  query("from").optional().isISO8601().withMessage("from must be an ISO date"),
  query("to").optional().isISO8601().withMessage("to must be an ISO date"),
  query("page").optional().isInt({ min: 1, max: 100000 }).withMessage("page must be a positive integer"),
  query("limit").optional().isInt({ min: 1, max: 200 }).withMessage("limit must be between 1 and 200"),
];

module.exports = { listAuditLogsValidator };
