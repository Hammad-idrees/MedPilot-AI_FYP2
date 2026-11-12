const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const { aiLimiter } = require("../middleware/rateLimiters");
const controller = require("../controllers/guidelineLibraryController");
const v = require("../validators/guidelineLibraryValidators");

const router = express.Router();

// The guideline library: AI-drafted treatment guidelines that a doctor reviews before anyone can use them.
// Doctors only; approving, rejecting and retiring record who did it and when.
router.use(requireAuth, requireRoles(["DOCTOR"]));

router.get("/", controller.list);
router.get("/:id", v.versionIdValidator, validateRequest, controller.get);
// the only route that calls the AI
router.post("/drafts", aiLimiter, v.draftValidator, validateRequest, controller.draftWithAi);
router.post("/revise/:slug", v.reviseValidator, validateRequest, controller.revise);
router.put("/:id", v.updateValidator, validateRequest, controller.update);
router.post("/:id/approve", v.approveValidator, validateRequest, controller.approve);
router.post("/:id/reject", v.reasonValidator, validateRequest, controller.reject);
router.post("/:id/retire", v.reasonValidator, validateRequest, controller.retire);

module.exports = router;
