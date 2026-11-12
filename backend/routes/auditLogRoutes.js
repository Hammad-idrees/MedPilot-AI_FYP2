const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/auditLogController");
const { listAuditLogsValidator } = require("../validators/auditLogValidators");

const router = express.Router();

// Who accessed what: system admins and lab administrators only
router.get(
  "/",
  requireAuth,
  requireRoles(["SYSTEM_ADMIN", "LAB_ADMIN"]),
  listAuditLogsValidator,
  validateRequest,
  controller.listAuditLogs,
);

module.exports = router;
