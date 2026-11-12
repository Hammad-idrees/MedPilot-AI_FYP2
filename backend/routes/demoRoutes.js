const express = require("express");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const { patientScopedValidator } = require("../validators/clinicalDataValidators");
const controller = require("../controllers/demoController");

const router = express.Router();

// Students: read-only access to fictional demo patients
router.use(requireAuth, requireRoles(["STUDENT"]));
router.get("/patients", controller.listPatients);
router.get("/patients/:patientId/overview", patientScopedValidator, validateRequest, controller.getOverview);

module.exports = router;
