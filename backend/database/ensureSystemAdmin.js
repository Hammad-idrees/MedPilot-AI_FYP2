const bcrypt = require("bcryptjs");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");

/**
 * Ensures a system admin user exists, created from env credentials.
 * Called on server start. If SYSTEM_ADMIN_EMAIL and SYSTEM_ADMIN_PASSWORD are set
 * and no SYSTEM_ADMIN user exists, one is created.
 */
async function ensureSystemAdmin() {
  try {
    if (!prisma.user) {
      logger.warn(
        "System admin not seeded: Prisma client may be stale. Run: npx prisma generate"
      );
      return;
    }
  } catch (e) {
    logger.warn("System admin not seeded: Prisma client issue. Run: npx prisma generate");
    return;
  }

  const email = process.env.SYSTEM_ADMIN_EMAIL;
  const password = process.env.SYSTEM_ADMIN_PASSWORD;
  const fullName =
    process.env.SYSTEM_ADMIN_FULL_NAME || "System Administrator";
  const phoneNumber = process.env.SYSTEM_ADMIN_PHONE || "N/A";
  const hospital = process.env.SYSTEM_ADMIN_HOSPITAL || "N/A";

  if (!email || !password) {
    logger.warn(
      "System admin not seeded: SYSTEM_ADMIN_EMAIL and SYSTEM_ADMIN_PASSWORD must be set in .env"
    );
    return;
  }

  try {
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await prisma.user.findFirst({
      where: { role: "SYSTEM_ADMIN" },
    });

    if (existing) {
      logger.info("System admin already exists", { userId: existing.id });
      return;
    }

    const hashedPassword = await bcrypt.hash(password, 10);
    const admin = await prisma.user.create({
      data: {
        fullName,
        email: normalizedEmail,
        password: hashedPassword,
        phoneNumber,
        hospital,
        role: "SYSTEM_ADMIN",
    },
    });

    logger.info("System admin created from env", {
      userId: admin.id,
      email: admin.email,
    });
  } catch (err) {
    logger.error("System admin seeding failed", { error: err.message });
  }
}

module.exports = { ensureSystemAdmin };

