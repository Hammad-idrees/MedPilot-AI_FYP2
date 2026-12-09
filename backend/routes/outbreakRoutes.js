const express = require("express");
const { body, param } = require("express-validator");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/outbreakController");

const router = express.Router();
const cityParam = param("city").isString().isLength({ min: 2, max: 40 }).matches(/^[a-z]+$/i).withMessage("city must be a city key");

// The disease radar (local outbreak activity per city) for doctors, who use it when they diagnose. Public, city-level
// information only. A refresh runs Claude web search (paid) at most once per city every 12 hours (see outbreakService).
router.get("/cities", requireAuth, requireRoles(["DOCTOR"]), controller.cities);
router.get("/:city/history", requireAuth, requireRoles(["DOCTOR"]), cityParam, validateRequest, controller.history);
router.get("/:city", requireAuth, requireRoles(["DOCTOR"]), cityParam, validateRequest, controller.radar);
router.post(
  "/:city/refresh", requireAuth, requireRoles(["DOCTOR"]), cityParam,
  body("claude").optional().isBoolean().withMessage("claude must be true or false"), validateRequest, controller.refresh,
);

module.exports = router;
