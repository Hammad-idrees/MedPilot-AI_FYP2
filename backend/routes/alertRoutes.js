const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/alertController");
const {
  idParam,
  listAlertsValidator,
  listFollowUpsValidator,
  createFollowUpValidator,
} = require("../validators/alertValidators");

const router = express.Router();

// Alerts and follow-ups belong to the doctor they are addressed to
router.use(requireAuth, requireRoles(["DOCTOR"]));

router.get("/alerts", listAlertsValidator, validateRequest, controller.listAlerts);
router.get("/alerts/unread-count", controller.unreadCount);
router.post("/alerts/:id/acknowledge", idParam, validateRequest, controller.acknowledgeAlert);
router.post("/alerts/:id/resolve", idParam, validateRequest, controller.resolveAlert);

router.get("/follow-ups", listFollowUpsValidator, validateRequest, controller.listFollowUps);
router.post("/follow-ups", createFollowUpValidator, validateRequest, controller.createFollowUp);
router.post("/follow-ups/:id/complete", idParam, validateRequest, controller.completeFollowUp);
router.post("/follow-ups/:id/cancel", idParam, validateRequest, controller.cancelFollowUp);

module.exports = router;
