const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/riskAssessmentController");
const { getProfileValidator, putProfileValidator } = require("../validators/riskProfileValidators");
const { careGapValidators } = require("../validators/careGapValidators");
const { patientScopedValidator, assessValidator, whatIfValidator } = require("../validators/riskAssessmentValidators");

const router = express.Router();
router.use(requireAuth, requireRoles(["DOCTOR"]));

router.get("/cohort", controller.cohort);
router.get("/cohort/triage", controller.triage);
router.get("/models", controller.models);
router.get("/patients/:patientId/inputs", patientScopedValidator, validateRequest, controller.getInputs);
router.get("/patients/:patientId/published-scores", patientScopedValidator, validateRequest, controller.publishedScores);
router.get("/patients/:patientId/history", patientScopedValidator, validateRequest, controller.history);
router.get("/patients/:patientId/profile", getProfileValidator, validateRequest, controller.getProfile);
router.put("/patients/:patientId/profile", putProfileValidator, validateRequest, controller.putProfile);
router.get("/patients/:patientId/trajectories", careGapValidators.patientScoped, validateRequest, controller.trajectories);
router.get("/patients/:patientId/care-gaps", careGapValidators.patientScoped, validateRequest, controller.careGaps);
router.post("/patients/:patientId/care-gaps/follow-up", careGapValidators.followUp, validateRequest, controller.createCareGapFollowUp);
router.get("/patients/:patientId/next-tests", patientScopedValidator, validateRequest, controller.nextTests);
router.get("/patients/:patientId/medication-risks", patientScopedValidator, validateRequest, controller.medicationRisks);
router.post("/patients/:patientId/assess", assessValidator, validateRequest, controller.assess);
router.post("/patients/:patientId/what-if", whatIfValidator, validateRequest, controller.whatIf);

module.exports = router;
