const express = require("express");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const aiEngineController = require("../controllers/aiEngineController");

const router = express.Router();

router.get("/health", requireAuth, requireRoles(["DOCTOR", "RECEPTIONIST", "SYSTEM_ADMIN"]), aiEngineController.health);

module.exports = router;
