const service = require("../services/riskAssessmentService");
const profileService = require("../services/riskProfileService");
const careGapService = require("../services/careGapService");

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
  getProfile: handler((req) => profileService.getProfile(req.user.id, req.params.patientId)),
  putProfile: handler((req) => profileService.saveProfile(req.user.id, req.params.patientId, req.body)),
  trajectories: handler((req) => careGapService.trajectories(req.user.id, req.params.patientId)),
  careGaps: handler((req) => careGapService.careGaps(req.user.id, req.params.patientId)),
  triage: handler((req) => careGapService.triage(req.user.id)),
  createCareGapFollowUp: async (req, res, next) => {
    try {
      const result = await careGapService.createCareGapFollowUp(req.user.id, req.params.patientId, req.body);
      res.status(result.created ? 201 : 200).json(result);
    } catch (err) {
      next(err);
    }
  },
};
