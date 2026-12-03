const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/literatureController");
const { askValidator, searchValidator } = require("../validators/literatureValidators");

const router = express.Router();

// PubMed search for doctors. Only the search text leaves the server; the AI rate limit is applied in app.js.
router.get("/search", requireAuth, requireRoles(["DOCTOR"]), searchValidator, validateRequest, controller.search);

// Cited answer to a clinical question (corrective RAG in the AI engine, summary by Claude, checked sentence by sentence).
router.post("/ask", requireAuth, requireRoles(["DOCTOR"]), askValidator, validateRequest, controller.ask);

module.exports = router;
