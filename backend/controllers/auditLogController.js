const auditLogService = require("../services/auditLogService");

const listAuditLogs = async (req, res, next) => {
  try {
    res.json(await auditLogService.listAuditLogs(req.query));
  } catch (error) {
    next(error);
  }
};

module.exports = { listAuditLogs };
