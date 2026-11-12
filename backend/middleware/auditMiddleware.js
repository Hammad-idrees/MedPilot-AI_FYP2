const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { buildAuditEntry } = require("../utils/auditEntry");

/**
 * Records every API request that reached a route, once the response is sent: reads, writes,
 * denied access and logins. A failure to write the audit row is logged and never affects the response.
 *
 * Handlers may set res.locals.auditUser (login has no req.user) and res.locals.auditAction
 * (to mark a lockout) before responding.
 */
function auditTrail(req, res, next) {
  res.on("finish", () => {
    const entry = buildAuditEntry({
      method: req.method,
      originalUrl: req.originalUrl,
      routePath: req.route?.path,
      body: req.body,
      status: res.statusCode,
      user: res.locals.auditUser || req.user,
      ip: req.ip,
      userAgent: req.get("user-agent"),
      override: res.locals.auditAction,
    });
    if (!entry) return;

    prisma.auditLog.create({ data: entry }).catch((error) => {
      logger.error("Audit log write failed", { message: error.message, route: entry.route });
    });
  });
  next();
}

module.exports = { auditTrail };
