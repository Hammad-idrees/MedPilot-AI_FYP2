const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/clinicalDataController");
const {
  recordVitalsValidator,
  createLabReportValidator,
  createVisitValidator,
  patientScopedValidator,
  labTrendValidator,
  consultationNoteValidator,
} = require("../validators/clinicalDataValidators");

const router = express.Router();
const clinicalStaff = [requireAuth, requireRoles(["DOCTOR", "RECEPTIONIST"])];
const doctorsOnly = [requireAuth, requireRoles(["DOCTOR"])];

router.get(
  "/reference-ranges",
  requireAuth,
  requireRoles(["DOCTOR", "RECEPTIONIST", "LAB_ADMIN"]),
  controller.listReferenceRanges,
);

router.post("/vitals", ...clinicalStaff, recordVitalsValidator, validateRequest, controller.recordVitals);
router.post("/labs", ...clinicalStaff, createLabReportValidator, validateRequest, controller.createLabReport);
router.post("/visits", ...doctorsOnly, createVisitValidator, validateRequest, controller.createVisit);

router.get("/patient/:patientId/overview", ...doctorsOnly, patientScopedValidator, validateRequest, controller.getPatientOverview);
router.get("/patient/:patientId/vitals", ...doctorsOnly, patientScopedValidator, validateRequest, controller.listVitals);
router.get("/patient/:patientId/labs", ...doctorsOnly, patientScopedValidator, validateRequest, controller.listLabReports);
router.get("/patient/:patientId/labs/trend", ...doctorsOnly, labTrendValidator, validateRequest, controller.getLabTrend);
router.get(
  "/patient/:patientId/consultation-note",
  ...doctorsOnly,
  consultationNoteValidator,
  validateRequest,
  controller.consultationNote,
);
router.get("/patient/:patientId/visits", ...doctorsOnly, patientScopedValidator, validateRequest, controller.listVisits);

module.exports = router;
