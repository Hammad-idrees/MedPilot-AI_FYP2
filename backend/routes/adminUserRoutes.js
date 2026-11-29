const express = require("express");
const { requireAuth, requireSystemAdmin } = require("../middleware/authMiddleware");
const validateRequest = require("../middleware/validationMiddleware");
const adminUserController = require("../controllers/adminUserController");
const {
  listUsersValidator,
  getUserValidator,
  updateUserValidator,
  setNurseDoctorsValidator,
  deleteUserValidator,
} = require("../validators/adminUserValidators");

const router = express.Router();

// All routes here are SYSTEM_ADMIN only
router.use(requireAuth, requireSystemAdmin);

// List users (optionally filter by role)
router.get("/", listUsersValidator, validateRequest, adminUserController.listUsers);

// Get one user
router.get("/:id", getUserValidator, validateRequest, adminUserController.getUserById);

// Update user details
router.patch(
  "/:id",
  updateUserValidator,
  validateRequest,
  adminUserController.updateUser,
);

// Replace the doctors a nurse works for
router.put("/:id/doctors", setNurseDoctorsValidator, validateRequest, adminUserController.setNurseDoctors);

// Delete user
router.delete(
  "/:id",
  deleteUserValidator,
  validateRequest,
  adminUserController.deleteUser,
);

module.exports = router;

