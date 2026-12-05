const clinicalDecisionSupportService = require("../services/clinicalDecisionSupportService");
const { claudeHealth } = require("../services/claudeDiagnosisService");
const { modelCard } = require("../services/diagnosisModelService");

const getPatientDifferential = async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const support = await clinicalDecisionSupportService.getDifferentialForAssignedPatient(
      req.user.id,
      patientId,
    );
    res.json({ support });
  } catch (error) {
    next(error);
  }
};

const runDiagnosis = async (req, res, next) => {
  try {
    const support = await clinicalDecisionSupportService.runDiagnosisForAssignedPatient(
      req.user.id,
      req.body,
    );
    res.json({ support });
  } catch (error) {
    next(error);
  }
};

// The optional AI explanation, on the doctor's request only.
const aiExplanation = async (req, res, next) => {
  try {
    const explanation = await clinicalDecisionSupportService.runAiExplanation(req.user.id, req.body);
    res.json({ explanation });
  } catch (error) {
    next(error);
  }
};

// Diagnosis 2.0 evidence review (StatPearls + MedGemma, verified sentence by sentence), on the doctor's request only.
const evidenceReview = async (req, res, next) => {
  try {
    const review = await clinicalDecisionSupportService.runEvidenceReview(req.user.id, req.body);
    if (!review.available) return res.status(503).json({ message: review.reason, review });
    return res.json({ review });
  } catch (error) {
    return next(error);
  }
};

// Whether the AI explanation can run (key set, model reachable), without spending tokens.
const aiExplanationStatus = async (_req, res, next) => {
  try {
    const result = await claudeHealth();
    res.status(200).json({ available: result.ok, ...result.body });
  } catch (error) {
    next(error);
  }
};

// The statistical model's card: data, method and evaluation, for the model card on the page.
const diagnosisModelCard = async (_req, res, next) => {
  try {
    const result = await modelCard();
    if (!result.available) return res.status(503).json({ message: result.reason });
    return res.json({ card: result.data });
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  getPatientDifferential,
  runDiagnosis,
  aiExplanation,
  evidenceReview,
  aiExplanationStatus,
  diagnosisModelCard,
};
