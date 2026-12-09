const app = require("./app");
const prisma = require("./utils/prisma");
const { ensureSystemAdmin } = require("./database/ensureSystemAdmin");
const { seedReferenceRanges } = require("./database/seedReferenceRanges");
const { purgeStaleSessions } = require("./services/sessionService");
const { raiseOverdueFollowUps } = require("./services/followUpService");
const { purgeExpiredAuditLogs } = require("./services/auditLogService");
const { startRadarSchedule } = require("./services/outbreak/outbreakService");
require("./utils/loadEnv").loadEnv();
const { assertSafeConfig } = require("./utils/startupChecks");
const { initKeyProvider } = require("./utils/encryption/keyProvider");

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    // Refuse to run with missing encryption keys or (in production) placeholder secrets
    assertSafeConfig();

    // Load the encryption keys (from KMS when KEY_PROVIDER=aws-kms). If they cannot be had, the server does not start.
    const keys = await initKeyProvider();
    console.log(`✅ Encryption keys loaded (${keys.source})`);

    // Test database connection
    await prisma.$connect();
    console.log("✅ Database connected successfully");

    // Ensure system admin exists (from .env credentials)
    await ensureSystemAdmin();

    // Keep lab reference ranges in sync with data/referenceRanges.js
    await seedReferenceRanges();

    // Housekeeping: drop expired sessions and old login-failure rows now and once a day
    const purge = () => purgeStaleSessions().catch((e) => console.error("Session purge failed:", e.message));
    await purge();
    setInterval(purge, 24 * 60 * 60 * 1000).unref();

    // Audit rows older than AUDIT_RETENTION_DAYS are deleted daily; with it unset the log is kept for ever
    const purgeAudit = () =>
      purgeExpiredAuditLogs()
        .then(({ deleted, retentionDays }) => deleted > 0 && console.log(`Audit log: removed ${deleted} rows older than ${retentionDays} days`))
        .catch((e) => console.error("Audit log purge failed:", e.message));
    await purgeAudit();
    setInterval(purgeAudit, 24 * 60 * 60 * 1000).unref();

    // Overdue follow-ups become alerts: at startup and then hourly
    const checkFollowUps = () => raiseOverdueFollowUps().catch((e) => console.error("Follow-up check failed:", e.message));
    await checkFollowUps();
    setInterval(checkFollowUps, 60 * 60 * 1000).unref();

    // Disease radar: the clinic city's outbreak snapshot is refreshed once a day (OUTBREAK_RADAR=0 switches it off)
    startRadarSchedule();

    // Start server
    app.listen(PORT, () => {
      console.log(`✅ Server running on port ${PORT}`);
      console.log(`✅ Health check: http://localhost:${PORT}/api/health`);
    });
  } catch (error) {
    console.error("❌ Server failed to start:", error);
    await prisma.$disconnect();
    process.exit(1);
  }
};

startServer();
