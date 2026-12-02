const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const { aiLimiter } = require("../middleware/rateLimiters");
const controller = require("../controllers/decisionSupportController");
const {
  treatmentPlanValidator,
  treatmentSuggestionValidator,
  treatmentComparisonValidator,
  patientScopedValidator,
  runCalculatorValidator,
  interviewSummaryValidator,
  interviewIdValidator,
} = require("../validators/decisionSupportValidators");

const router = express.Router();

// Tools for doctors: calculators, guideline treatment plans, lab-pattern suggestions. These are rule-based;
// only the two treatment-AI routes below call a model, and they carry the AI rate limit.
router.use(requireAuth, requireRoles(["DOCTOR"]));

router.get("/calculators", controller.listCalculators);
router.post("/calculators/:id", runCalculatorValidator, validateRequest, controller.runCalculator);
router.get("/patients/:patientId/calculator-inputs", patientScopedValidator, validateRequest, controller.calculatorInputs);

router.get("/interviews", controller.listInterviews);
router.get("/interviews/:id", interviewIdValidator, validateRequest, controller.getInterview);
router.post("/interviews/:id/summary", interviewSummaryValidator, validateRequest, controller.summarizeInterview);

router.get("/guidelines", controller.listGuidelines);
// Average effect of each regimen of one guideline for this patient (no AI, nothing saved).
router.post("/patients/:patientId/treatment-comparison", treatmentComparisonValidator, validateRequest, controller.treatmentComparison);
router.post("/patients/:patientId/treatment-plan", treatmentPlanValidator, validateRequest, controller.treatmentPlan);
// AI: which approved regimen fits this patient (way 1), and a safety-checked suggestion when no guideline applies (way 2)
router.post("/patients/:patientId/treatment-advice", aiLimiter, treatmentPlanValidator, validateRequest, controller.treatmentAdvice);
router.post("/patients/:patientId/treatment-suggestion", aiLimiter, treatmentSuggestionValidator, validateRequest, controller.suggestTreatment);

router.get("/patients/:patientId/lab-interpretation", patientScopedValidator, validateRequest, controller.labInterpretation);
// AI explanation of all the results together (billed; only on the doctor's click)
router.post("/patients/:patientId/lab-interpretation/ai", aiLimiter, patientScopedValidator, validateRequest, controller.labAiExplanation);

module.exports = router;
