const decisionSupportService = require("../services/decisionSupportService");
const treatmentComparisonService = require("../services/treatmentComparisonService");
const { describeCalculators, runCalculator } = require("../utils/calculators");
const { describeInterviews, describeInterview, summarizeInterview } = require("../utils/interview");

const wrap = (fn) => async (req, res, next) => {
  try {
    res.json(await fn(req));
  } catch (error) {
    next(error);
  }
};

const patientId = (req) => Number(req.params.patientId);

module.exports = {
  listInterviews: wrap(async () => ({ interviews: describeInterviews() })),
  getInterview: wrap(async (req) => ({ interview: describeInterview(req.params.id) })),
  summarizeInterview: wrap(async (req) => ({ summary: summarizeInterview(req.params.id, req.body.answers) })),
  listCalculators: wrap(async () => ({ calculators: describeCalculators() })),
  runCalculator: wrap(async (req) => ({ result: runCalculator(req.params.id, req.body.inputs) })),
  calculatorInputs: wrap((req) => decisionSupportService.calculatorInputs(req.user.id, patientId(req))),
  listGuidelines: wrap(() => decisionSupportService.listGuidelines()),
  treatmentPlan: wrap(async (req) => ({ plan: await decisionSupportService.treatmentPlan(req.user.id, patientId(req), req.body) })),
  treatmentComparison: wrap((req) => treatmentComparisonService.treatmentComparison(req.user.id, patientId(req), req.body)),
  treatmentAdvice: wrap((req) => decisionSupportService.treatmentAdvice(req.user.id, patientId(req), req.body)),
  suggestTreatment: wrap((req) => decisionSupportService.suggestTreatment(req.user.id, patientId(req), req.body)),
  labInterpretation: wrap((req) => decisionSupportService.labInterpretation(req.user.id, patientId(req))),
  labAiExplanation: wrap((req) => decisionSupportService.labAiExplanation(req.user.id, patientId(req))),
};
