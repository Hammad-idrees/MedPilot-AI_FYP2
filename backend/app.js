const express = require("express");
const cors = require("cors");
const helmet = require("helmet");
require("./utils/loadEnv").loadEnv();
const authRoutes = require("./routes/authRoutes");
const patientRoutes = require("./routes/patientRoutes");
const userRoutes = require("./routes/userRoutes");
const adminUserRoutes = require("./routes/adminUserRoutes");
const adminStatsRoutes = require("./routes/adminStatsRoutes");
const clinicalDecisionSupportRoutes = require("./routes/clinicalDecisionSupportRoutes");
const xrayRoutes = require("./routes/xrayRoutes");
const patientRecordRoutes = require("./routes/patientRecordRoutes");
const clinicalDataRoutes = require("./routes/clinicalDataRoutes");
const aiEngineRoutes = require("./routes/aiEngineRoutes");
const medicationSafetyRoutes = require("./routes/medicationSafetyRoutes");
const riskAssessmentRoutes = require("./routes/riskAssessmentRoutes");
const riskSettingsRoutes = require("./routes/riskSettingsRoutes");
const auditLogRoutes = require("./routes/auditLogRoutes");
const researchRoutes = require("./routes/researchRoutes");
const demoRoutes = require("./routes/demoRoutes");
const alertRoutes = require("./routes/alertRoutes");
const decisionSupportRoutes = require("./routes/decisionSupportRoutes");
const guidelineLibraryRoutes = require("./routes/guidelineLibraryRoutes");
const labReportRoutes = require("./routes/labReportRoutes");
const literatureRoutes = require("./routes/literatureRoutes");
const outbreakRoutes = require("./routes/outbreakRoutes");
const voiceRoutes = require("./routes/voiceRoutes");
const errorHandler = require("./middleware/errorHandler");
const { auditTrail } = require("./middleware/auditMiddleware");
const { loginLimiter, refreshLimiter, aiLimiter, apiLimiter } = require("./middleware/rateLimiters");
const healthRoutes = require("./routes/healthRoutes");

const app = express();

// Behind a reverse proxy, set TRUST_PROXY to the number of proxy hops so req.ip (used by the rate
// limiter and the audit log) is the real client address and cannot be spoofed with X-Forwarded-For.
const trustProxyHops = Number.parseInt(process.env.TRUST_PROXY, 10);
if (Number.isInteger(trustProxyHops) && trustProxyHops > 0) {
  app.set("trust proxy", trustProxyHops);
}

// Security middleware
app.use(helmet());

// CORS: CLIENT_URL may list several origins separated by commas. Outside production, the Vite dev server is also
// accepted on any localhost port, because Vite moves to 5174, 5175, ... when 5173 is already taken.
const allowedOrigins = String(process.env.CLIENT_URL || "")
  .split(",")
  .map((o) => o.trim().replace(/\/$/, ""))
  .filter(Boolean);
const LOCAL_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;
app.use(
  cors({
    origin(origin, callback) {
      // requests without an Origin header (curl, server to server) are not CORS requests
      if (!origin) return callback(null, true);
      const allowed =
        allowedOrigins.includes(origin) || (process.env.NODE_ENV !== "production" && LOCAL_DEV_ORIGIN.test(origin));
      return callback(null, allowed);
    },
    credentials: true,
  }),
);

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Health checks first: outside the rate limits and the audit trail, so a monitor polling often is neither throttled nor logged
app.use("/api/health", healthRoutes);

// Rate limits, then the audit trail (records every request that reaches a route)
app.use("/api", apiLimiter);
app.use("/api/auth/login", loginLimiter);
app.use("/api/auth/refresh", refreshLimiter);
app.use(["/api/ai-engine", "/api/clinical-support", "/api/xray", "/api/literature", "/api/voice"], aiLimiter);
app.use(
  ["/api/predictive/patients/:patientId/assess", "/api/predictive/patients/:patientId/what-if", "/api/predictive/patients/:patientId/next-tests"],
  aiLimiter,
);
app.use(auditTrail);

//--> Routes
app.use("/api/auth", authRoutes);
app.use("/api/patients", patientRoutes);
app.use("/api/users", userRoutes);
app.use("/api/admin/users", adminUserRoutes);
app.use("/api/admin/audit-logs", auditLogRoutes);
app.use("/api/admin", adminStatsRoutes);
app.use("/api/clinical-support", clinicalDecisionSupportRoutes);
app.use("/api/xray", xrayRoutes);
app.use("/api/patient-records", patientRecordRoutes);
app.use("/api/clinical-data", clinicalDataRoutes);
app.use("/api/ai-engine", aiEngineRoutes);
app.use("/api/medication-safety", medicationSafetyRoutes);
// settings, performance and recalibration (administrator and doctor routes) are matched before the doctor-only router
app.use("/api/predictive", riskSettingsRoutes);
app.use("/api/predictive", riskAssessmentRoutes);
app.use("/api/research", researchRoutes);
app.use("/api/demo", demoRoutes);
app.use("/api/doctor", alertRoutes);
app.use("/api/decision-support", decisionSupportRoutes);
app.use("/api/guideline-library", guidelineLibraryRoutes);
app.use("/api/lab-reports", labReportRoutes);
app.use("/api/literature", literatureRoutes);
app.use("/api/outbreak", outbreakRoutes);
app.use("/api/voice", voiceRoutes);


// 404 handler
app.use((req, res) => {
  res.status(404).json({ message: "Route not found" });
});

// Global error handler
app.use(errorHandler);

module.exports = app;
