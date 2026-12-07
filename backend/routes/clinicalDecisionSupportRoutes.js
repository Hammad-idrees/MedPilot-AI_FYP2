const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const clinicalDecisionSupportController = require("../controllers/clinicalDecisionSupportController");
const neuralModelController = require("../controllers/neuralModelController");
const { neuralDiagnosisValidator } = require("../validators/neuralModelValidators");
const {
  patientDifferentialValidator,
  runDiagnosisValidator,
} = require("../validators/clinicalDecisionSupportValidators");

const router = express.Router();

router.get(
  "/patients/:id/differential",
  requireAuth,
  requireRoles(["DOCTOR"]),
  patientDifferentialValidator,
  validateRequest,
  clinicalDecisionSupportController.getPatientDifferential,
);

router.post(
  "/diagnosis",
  requireAuth,
  requireRoles(["DOCTOR"]),
  runDiagnosisValidator,
  validateRequest,
  clinicalDecisionSupportController.runDiagnosis,
);

// Optional explanation from Claude, run only when the doctor asks for it.
router.post(
  "/diagnosis/ai-explanation",
  requireAuth,
  requireRoles(["DOCTOR"]),
  runDiagnosisValidator,
  validateRequest,
  clinicalDecisionSupportController.aiExplanation,
);

// Diagnosis 2.0 evidence review: slow (MedGemma on Modal), run only when the doctor asks for it.
router.post(
  "/diagnosis/evidence-review",
  requireAuth,
  requireRoles(["DOCTOR"]),
  runDiagnosisValidator,
  validateRequest,
  clinicalDecisionSupportController.evidenceReview,
);

// Research model: neural partial-answer ensemble with a conformal differential and the next question (de-identified input only).
router.post("/neural-diagnosis", requireAuth, requireRoles(["DOCTOR"]), neuralDiagnosisValidator, validateRequest, neuralModelController.neuralDiagnosis);

router.get("/diagnosis/ai-explanation/status", requireAuth, requireRoles(["DOCTOR"]), clinicalDecisionSupportController.aiExplanationStatus);

router.get("/diagnosis/model-card", requireAuth, requireRoles(["DOCTOR"]), clinicalDecisionSupportController.diagnosisModelCard);

module.exports = router;
