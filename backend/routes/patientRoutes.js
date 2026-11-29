const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const patientController = require("../controllers/patientController");
const {
  createPatientValidator,
  assignPatientValidator,
  deletePatientValidator,
  updatePatientValidator,
} = require("../validators/patientValidators");

const router = express.Router();

// Receptionist lists patients (for assignment UI)
router.get(
  "/",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  patientController.listPatients,
);

// Doctor lists only their assigned patients
router.get(
  "/my",
  requireAuth,
  requireRoles(["DOCTOR"]),
  patientController.listMyAssignedPatients,
);

// Nurse lists the patients of the doctors they are linked to (a short record: no phone number or national ID)
router.get(
  "/nurse",
  requireAuth,
  requireRoles(["NURSE"]),
  patientController.listNursePatients,
);

// Receptionist creates patients
router.post(
  "/",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  createPatientValidator,
  validateRequest,
  patientController.createPatient,
);

// Receptionist fetches a single patient by id
router.get(
  "/:id",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  patientController.getPatientById,
);

// Receptionist updates patient details
router.put(
  "/:id",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  updatePatientValidator,
  validateRequest,
  patientController.updatePatient,
);

// Receptionist assigns (or reassigns) patient to a doctor
router.put(
  "/:id/assign",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  assignPatientValidator,
  validateRequest,
  patientController.assignPatientToDoctor,
);

// Receptionist removes a patient's doctor assignment
router.delete(
  "/:id/assign",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  deletePatientValidator,
  validateRequest,
  patientController.removePatientAssignment,
);

// Receptionist deletes patient (even if assigned to a doctor)
router.delete(
  "/:id",
  requireAuth,
  requireRoles(["RECEPTIONIST"]),
  deletePatientValidator,
  validateRequest,
  patientController.deletePatient,
);

module.exports = router;

