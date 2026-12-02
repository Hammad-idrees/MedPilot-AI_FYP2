const express = require("express");
const { checkReadiness } = require("../services/healthService");

// Used by container healthchecks and the uptime probe. Mounted before the rate limiter and the audit trail (see app.js): a monitor polling often
// must neither be throttled (a 429 would look like downtime) nor fill the audit log.
const router = express.Router();

router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

// Liveness: the process is up and serving. It touches nothing else, so a database outage cannot make the process look dead.
router.get("/", (req, res) => {
  res.json({
    status: "✅ MedPilot AI Backend is running",
    timestamp: new Date().toISOString(),
  });
});

// Readiness: the process can reach its database. 503 when it cannot.
router.get("/ready", async (req, res, next) => {
  try {
    const { ready, checks } = await checkReadiness();
    res.status(ready ? 200 : 503).json({
      status: ready ? "ready" : "not_ready",
      checks,
      timestamp: new Date().toISOString(),
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
