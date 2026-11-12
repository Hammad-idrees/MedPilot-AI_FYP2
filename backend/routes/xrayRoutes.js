const express = require("express");
const multer = require("multer");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const xrayController = require("../controllers/xrayController");

const router = express.Router();

// Store upload in memory (buffer), max 15 MB
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!file.mimetype.startsWith("image/")) {
      return cb(new Error("Only image files are accepted"), false);
    }
    cb(null, true);
  },
});

// Health-check proxy (unauthenticated so the frontend status badge can call it)
router.get("/health", xrayController.health);

// Analyze endpoint — doctors only
router.post(
  "/analyze",
  requireAuth,
  requireRoles(["DOCTOR"]),
  upload.single("file"),
  xrayController.analyze,
);

module.exports = router;
