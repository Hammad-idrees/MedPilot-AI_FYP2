const express = require("express");
const {
  loginValidator,
  refreshValidator,
  doctorCreateValidator,
  receptionistCreateValidator,
  staffCreateValidator,
} = require("../validators/authValidators");
const { doctorAccountUpdateValidator } = require("../validators/accountValidators");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireSystemAdmin, requireRoles } = require("../middleware/authMiddleware");
const authController = require("../controllers/authController");

const router = express.Router();

// --- Public: login (doctors, receptionists, and system admin use this)
router.post(
  "/login",
  loginValidator,
  validateRequest,
  authController.login,
);

// --- Public: trade a refresh token for a new access token (rotates the refresh token)
router.post("/refresh", refreshValidator, validateRequest, authController.refresh);

// --- End a session (by refresh token or access token); public so an expired access token can still sign out
router.post("/logout", authController.logout);

// --- Protected: only system admin can create users
router.post(
  "/admin/create-doctor",
  requireAuth,
  requireSystemAdmin,
  doctorCreateValidator,
  validateRequest,
  authController.createDoctor,
);

router.post(
  "/admin/create-receptionist",
  requireAuth,
  requireSystemAdmin,
  receptionistCreateValidator,
  validateRequest,
  authController.createReceptionist,
);

router.post(
  "/admin/create-staff",
  requireAuth,
  requireSystemAdmin,
  staffCreateValidator,
  validateRequest,
  authController.createStaff,
);

// --- Authenticated doctor: update own account (name, phone, password)
router.patch(
  "/me",
  requireAuth,
  requireRoles(["DOCTOR"]),
  doctorAccountUpdateValidator,
  validateRequest,
  authController.patchMyDoctorAccount,
);

module.exports = router;

