const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const clinicalDecisionSupportController = require("../controllers/clinicalDecisionSupportController");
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

module.exports = router;
