const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles, requireSystemAdmin } = require("../middleware/authMiddleware");
const controller = require("../controllers/riskSettingsController");
const v = require("../validators/riskSettingsValidators");

// Mounted at /api/predictive BEFORE the doctor-only router, and guarded route by route: a router-level guard here would
// turn away every request that is meant to fall through to the doctor routes.
const router = express.Router();

const doctorOrAdmin = [requireAuth, requireRoles(["DOCTOR", "SYSTEM_ADMIN"])];
const adminOnly = [requireAuth, requireSystemAdmin];

router.get("/settings", ...doctorOrAdmin, controller.getSettings);
router.put("/settings", ...adminOnly, v.putSettingsValidator, validateRequest, controller.putSettings);
router.get("/settings/history", ...adminOnly, v.historyValidator, validateRequest, controller.settingsHistory);

router.get("/performance", ...doctorOrAdmin, controller.performance);
router.get("/dashboard", ...doctorOrAdmin, controller.dashboard);

router.get("/recalibration", ...adminOnly, controller.recalibrationStatus);
router.post("/recalibration/propose", ...adminOnly, v.proposeValidator, validateRequest, controller.propose);
router.post("/recalibration/:id/activate", ...adminOnly, v.activateValidator, validateRequest, controller.activate);
router.post("/recalibration/:id/retire", ...adminOnly, v.retireValidator, validateRequest, controller.retire);

module.exports = router;
