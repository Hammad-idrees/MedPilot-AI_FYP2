const settings = require("../services/riskSettingsService");
const outcomes = require("../services/riskOutcomeService");
const recalibration = require("../services/riskRecalibrationService");
const dashboard = require("../services/clinicDashboardService");

// `auditAction` marks the audit row of a successful change with what it was, on top of the generic WRITE entry.
const handler = (fn, { status = 200, auditAction } = {}) => async (req, res, next) => {
  try {
    const result = await fn(req);
    if (auditAction) res.locals.auditAction = auditAction;
    res.status(status).json(result);
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getSettings: handler(() => settings.settingsView()),
  putSettings: handler((req) => settings.updateSettings(req.user.id, req.body), { auditAction: "RISK_SETTINGS_CHANGE" }),
  settingsHistory: handler(async (req) => ({ history: await settings.history(req.query.limit) })),
  performance: handler((req) => outcomes.performance(req.user)),
  dashboard: handler((req) => dashboard.dashboard(req.user)),
  recalibrationStatus: handler(() => recalibration.status()),
  propose: handler((req) => recalibration.propose(req.user.id, req.body), { auditAction: "RISK_RECALIBRATION_PROPOSE" }),
  activate: handler(async (req) => ({ recalibration: await recalibration.activate(req.user.id, Number(req.params.id), req.body) }), { auditAction: "RISK_RECALIBRATION_ACTIVATE" }),
  retire: handler(async (req) => ({ recalibration: await recalibration.retire(req.user.id, Number(req.params.id), req.body) }), { auditAction: "RISK_RECALIBRATION_RETIRE" }),
};
