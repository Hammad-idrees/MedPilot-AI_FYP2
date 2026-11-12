const express = require("express");
const multer = require("multer");
const validateRequest = require("../middleware/validationMiddleware");
const { requireAuth, requireRoles } = require("../middleware/authMiddleware");
const { aiLimiter } = require("../middleware/rateLimiters");
const labReportController = require("../controllers/labReportController");
const { ValidationError } = require("../utils/errors");
const {
  extractValidator,
  verifyValidator,
  listValidator,
  reportIdValidator,
} = require("../validators/labReportValidators");

const ACCEPTED_TYPES = ["application/pdf", "image/jpeg", "image/jpg", "image/png", "image/webp"];

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (!ACCEPTED_TYPES.includes(file.mimetype)) {
      return cb(new ValidationError("Only JPG, PNG, WEBP or PDF lab reports are accepted"));
    }
    cb(null, true);
  },
});

function uploadReport(req, res, next) {
  upload.single("file")(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      return next(new ValidationError(err.code === "LIMIT_FILE_SIZE" ? "File exceeds 15 MB" : err.message));
    }
    next(err);
  });
}

const router = express.Router();

router.use(requireAuth);

// whether the optional AI reader can be offered on the scan page
router.get("/ai-status", requireRoles(["RECEPTIONIST"]), labReportController.aiStatus);

// runs the OCR engine, and the AI reader when chosen: counted with the other AI routes
router.post(
  "/extract",
  aiLimiter,
  requireRoles(["RECEPTIONIST"]),
  uploadReport,
  extractValidator,
  validateRequest,
  labReportController.extract,
);

router.put("/:id", requireRoles(["RECEPTIONIST"]), verifyValidator, validateRequest, labReportController.verify);

router.delete("/:id", requireRoles(["RECEPTIONIST"]), reportIdValidator, validateRequest, labReportController.remove);

router.get(
  "/patient/:patientId",
  requireRoles(["RECEPTIONIST", "DOCTOR"]),
  listValidator,
  validateRequest,
  labReportController.listForPatient,
);

router.get(
  "/:id/file",
  requireRoles(["RECEPTIONIST", "DOCTOR"]),
  reportIdValidator,
  validateRequest,
  labReportController.getFile,
);

module.exports = router;
