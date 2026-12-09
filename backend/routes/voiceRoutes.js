const express = require("express");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/voiceController");

const router = express.Router();
const doctorsOnly = [requireAuth, requireRoles(["DOCTOR"])];

// Which model the voice assistant uses (Grok, Claude or Gemini Live). The AI rate limit is applied in app.js.
router.get("/config", ...doctorsOnly, controller.config);
// Gemini Live: a short-lived token for one voice session.
router.post("/token", ...doctorsOnly, controller.token);
// Grok or Claude: one turn of the conversation (the browser runs the tools and sends the results back).
router.post("/chat", ...doctorsOnly, controller.chat);

module.exports = router;
