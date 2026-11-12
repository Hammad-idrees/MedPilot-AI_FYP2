const express = require("express");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const userController = require("../controllers/userController");

const router = express.Router();

// Receptionist needs a doctor list for assignment flows
router.get(
  "/doctors",
  requireAuth,
  requireRoles(["RECEPTIONIST", "SYSTEM_ADMIN"]),
  userController.listDoctors,
);

module.exports = router;

