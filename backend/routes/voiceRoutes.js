const express = require("express");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/voiceController");

const router = express.Router();

// A short-lived token for one voice session. The AI rate limit is applied in app.js.
router.post("/token", requireAuth, requireRoles(["DOCTOR"]), controller.token);

module.exports = router;
