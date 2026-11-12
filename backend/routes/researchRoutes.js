const express = require("express");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const controller = require("../controllers/researchController");

const router = express.Router();

// De-identified, read-only dataset for researchers
router.get("/dataset", requireAuth, requireRoles(["RESEARCHER"]), controller.getDataset);

module.exports = router;
