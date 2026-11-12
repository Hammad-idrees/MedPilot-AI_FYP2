const express = require("express");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const validateRequest = require("../middleware/validationMiddleware");
const { savePrescriptionValidator } = require("../validators/medicationSafetyValidators");
const { saveDiagnosisValidator, saveXrayValidator } = require("../validators/patientRecordValidators");
const { saveDiagnosis, savePrescription, saveXray, getPatientRecords } = require("../controllers/patientRecordController");

const router = express.Router();

// All endpoints — doctor only
router.use(requireAuth, requireRoles(["DOCTOR"]));

router.post("/diagnosis",         saveDiagnosisValidator, validateRequest, saveDiagnosis);
router.post("/prescription",      savePrescriptionValidator, validateRequest, savePrescription);
router.post("/xray",              saveXrayValidator, validateRequest, saveXray);
router.get("/patient/:patientId", getPatientRecords);

module.exports = router;
