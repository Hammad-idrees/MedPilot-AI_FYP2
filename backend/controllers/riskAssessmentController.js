const service = require("../services/riskAssessmentService");

const handler = (fn, status = 200) => async (req, res, next) => {
  try {
    res.status(status).json(await fn(req));
  } catch (err) {
    next(err);
  }
};

module.exports = {
  getInputs: handler((req) => service.getInputs(req.user.id, req.params.patientId)),
  assess: handler((req) => service.assess(req.user.id, req.params.patientId, req.body.overrides || {}), 201),
  whatIf: handler((req) => service.whatIf(req.user.id, req.params.patientId, req.body.changes)),
  history: handler(async (req) => ({ assessments: await service.history(req.user.id, req.params.patientId) })),
  cohort: handler(async (req) => ({ patients: await service.cohort(req.user.id) })),
  models: handler(() => service.modelCards()),
};
