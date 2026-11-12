const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/literatureController");
const { searchValidator } = require("../validators/literatureValidators");

const router = express.Router();

// PubMed search for doctors. Only the search text leaves the server; the AI rate limit is applied in app.js.
router.get("/search", requireAuth, requireRoles(["DOCTOR"]), searchValidator, validateRequest, controller.search);

module.exports = router;
