const alertService = require("../services/alertService");
const followUpService = require("../services/followUpService");

const wrap = (fn) => async (req, res, next) => {
  try {
    res.json(await fn(req));
  } catch (error) {
    next(error);
  }
};

const listAlerts = wrap((req) => alertService.listForDoctor(req.user.id, { status: req.query.status, limit: req.query.limit }));
const unreadCount = wrap(async (req) => ({ unreadCount: await alertService.countUnread(req.user.id) }));
const acknowledgeAlert = wrap(async (req) => ({ alert: await alertService.acknowledge(req.user.id, Number(req.params.id)) }));
const resolveAlert = wrap(async (req) => ({ alert: await alertService.resolve(req.user.id, Number(req.params.id)) }));

const listFollowUps = wrap(async (req) => ({ followUps: await followUpService.listForDoctor(req.user.id, { status: req.query.status }) }));
const completeFollowUp = wrap(async (req) => ({ followUp: await followUpService.complete(req.user.id, Number(req.params.id)) }));
const cancelFollowUp = wrap(async (req) => ({ followUp: await followUpService.cancel(req.user.id, Number(req.params.id)) }));

const createFollowUp = async (req, res, next) => {
  try {
    const followUp = await followUpService.create(req.user.id, req.body);
    res.status(201).json({ followUp });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  listAlerts,
  unreadCount,
  acknowledgeAlert,
  resolveAlert,
  listFollowUps,
  createFollowUp,
  completeFollowUp,
  cancelFollowUp,
};
