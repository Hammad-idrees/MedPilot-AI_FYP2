const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/riskAssessmentController");
const neuralModelController = require("../controllers/neuralModelController");
const { neuralRiskValidator } = require("../validators/neuralModelValidators");
const { getProfileValidator, putProfileValidator } = require("../validators/riskProfileValidators");
const { careGapValidators } = require("../validators/careGapValidators");
const { patientScopedValidator, assessValidator, whatIfValidator } = require("../validators/riskAssessmentValidators");

const router = express.Router();
router.use(requireAuth);

// A nurse may read what an assessment is built from, edit the risk profile and run an assessment. Everything else here stays with the doctor.
const doctorOnly = requireRoles(["DOCTOR"]);
const doctorOrNurse = requireRoles(["DOCTOR", "NURSE"]);

// Research model: monotone neural screening scores for prevalent disease from measurements only (no patient id).
router.post("/neural-risk", doctorOrNurse, neuralRiskValidator, validateRequest, neuralModelController.neuralRisk);
router.get("/cohort", doctorOnly, controller.cohort);
router.get("/cohort/triage", doctorOnly, controller.triage);
router.get("/models", doctorOnly, controller.models);
router.get("/patients/:patientId/inputs", doctorOrNurse, patientScopedValidator, validateRequest, controller.getInputs);
router.get("/patients/:patientId/published-scores", doctorOrNurse, patientScopedValidator, validateRequest, controller.publishedScores);
router.get("/patients/:patientId/history", doctorOrNurse, patientScopedValidator, validateRequest, controller.history);
router.get("/patients/:patientId/profile", doctorOrNurse, getProfileValidator, validateRequest, controller.getProfile);
router.put("/patients/:patientId/profile", doctorOrNurse, putProfileValidator, validateRequest, controller.putProfile);
router.get("/patients/:patientId/trajectories", doctorOrNurse, careGapValidators.patientScoped, validateRequest, controller.trajectories);
router.get("/patients/:patientId/care-gaps", doctorOrNurse, careGapValidators.patientScoped, validateRequest, controller.careGaps);
router.post("/patients/:patientId/care-gaps/follow-up", doctorOnly, careGapValidators.followUp, validateRequest, controller.createCareGapFollowUp);
router.get("/patients/:patientId/next-tests", doctorOnly, patientScopedValidator, validateRequest, controller.nextTests);
router.get("/patients/:patientId/medication-risks", doctorOnly, patientScopedValidator, validateRequest, controller.medicationRisks);
router.post("/patients/:patientId/assess", doctorOrNurse, assessValidator, validateRequest, controller.assess);
router.post("/patients/:patientId/what-if", doctorOnly, whatIfValidator, validateRequest, controller.whatIf);

module.exports = router;
