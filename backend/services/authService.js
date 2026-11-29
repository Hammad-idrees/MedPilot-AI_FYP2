const bcrypt = require("bcryptjs");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { authConfig } = require("../utils/authConfig");
const { ConflictError, UnauthorizedError, ValidationError } = require("../utils/errors");

const sanitizeUser = (user) => {
  if (!user) return null;
  const { password, doctorProfileId, receptionistProfileId, ...safeUser } = user;
  return safeUser;
};

// Compared against when the email is unknown so a miss costs the same as a wrong password.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", 10);
const INVALID_LOGIN = "Invalid email or password";

/**
 * Login: validate email/password and return user (no password).
 * Every failure looks identical (unknown email, wrong password, locked out) so the response does not
 * reveal which accounts exist. After MAX_FAILED_LOGINS wrong passwords from one address, that address
 * is locked out of that account for LOCKOUT_SECONDS. The lock is per (account, address) on purpose:
 * a lock on the account alone would let anyone who knows an email keep the real user out.
 * `onLocked` lets the caller mark the audit row.
 */
async function login(email, password, { ip, onLocked } = {}) {
  const address = ip ? String(ip).slice(0, 64) : "unknown";
  const user = await prisma.user.findUnique({
    where: { email: email?.trim()?.toLowerCase() },
    include: {
      doctorProfile: { select: { id: true, specialization: true, licenceNumber: true } },
      receptionistProfile: { select: { id: true } },
    },
  });

  const valid = await bcrypt.compare(String(password ?? ""), user ? user.password : DUMMY_HASH);

  if (user) {
    const failure = await prisma.loginFailure.findUnique({ where: { userId_ip: { userId: user.id, ip: address } } });
    if (failure?.lockedUntil && failure.lockedUntil > new Date()) {
      onLocked?.();
      throw new UnauthorizedError(INVALID_LOGIN);
    }
  }

  if (!user || !valid) {
    if (user) await recordFailedLogin(user.id, address);
    throw new UnauthorizedError(INVALID_LOGIN);
  }

  await prisma.loginFailure.deleteMany({ where: { userId: user.id, ip: address } });

  logger.info("User logged in", { userId: user.id, role: user.role });
  return sanitizeUser(user);
}

// Atomic: concurrent guesses cannot all read the same count and dodge the lock.
async function recordFailedLogin(userId, ip) {
  const where = { userId_ip: { userId, ip } };
  // an expired lockout starts a fresh count
  await prisma.loginFailure.deleteMany({ where: { userId, ip, lockedUntil: { lt: new Date() } } });
  const row = await prisma.loginFailure.upsert({
    where,
    create: { userId, ip, count: 1 },
    update: { count: { increment: 1 } },
  });
  if (row.count >= authConfig.maxFailedLogins() && !row.lockedUntil) {
    await prisma.loginFailure.updateMany({
      where: { id: row.id, lockedUntil: null },
      data: { lockedUntil: new Date(Date.now() + authConfig.lockoutSeconds() * 1000) },
    });
    logger.warn("Sign-in locked after repeated failures", { userId });
  }
}

// System admin creates a doctor account
const createDoctorUser = async ({
  fullName,
  email,
  password,
  phoneNumber,
  hospital,
  specialization,
  licenceNumber,
}) => {
  const normalizedEmail = email?.trim()?.toLowerCase();

  const existingUser = await prisma.user.findUnique({
    where: { email: normalizedEmail },
  });

  if (existingUser) {
    throw new ConflictError("An account with this email already exists");
  }

  const existingLicence = await prisma.doctorProfile.findUnique({
    where: { licenceNumber },
    select: { id: true },
  });

  if (existingLicence) {
    throw new ConflictError("Licence number is already in use");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: {
      fullName,
      email: normalizedEmail,
      password: hashedPassword,
      phoneNumber,
      hospital,
      role: "DOCTOR",
      doctorProfile: {
        create: {
          specialization,
          licenceNumber,
        },
      },
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNumber: true,
      hospital: true,
      role: true,
      doctorProfile: {
        select: {
          id: true,
          specialization: true,
          licenceNumber: true,
        },
      },
      createdAt: true,
    },
  });

  logger.info("Doctor account created", { userId: user.id, email: user.email });

  return sanitizeUser(user);
};

// System admin creates a receptionist account
const createReceptionistUser = async ({
  fullName,
  email,
  password,
  phoneNumber,
  hospital,
}) => {
  const existingUser = await prisma.user.findUnique({
    where: { email },
  });

  if (existingUser) {
    throw new ConflictError("An account with this email already exists");
  }

  const hashedPassword = await bcrypt.hash(password, 10);

  const user = await prisma.user.create({
    data: {
      fullName,
      email,
      password: hashedPassword,
      phoneNumber,
      hospital,
      role: "RECEPTIONIST",
      receptionistProfile: {
        create: {},
      },
    },
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNumber: true,
      hospital: true,
      role: true,
      receptionistProfile: {
        select: {
          id: true,
        },
      },
      createdAt: true,
    },
  });

  logger.info("Receptionist account created", {
    userId: user.id,
    email: user.email,
  });

  return sanitizeUser(user);
};

// System admin creates a lab administrator, researcher, student or nurse (no clinical profile). A nurse is linked to one or more doctors.
const createStaffUser = async ({ fullName, email, password, phoneNumber, hospital, role, doctorIds }) => {
  const normalizedEmail = email?.trim()?.toLowerCase();
  if (await prisma.user.findUnique({ where: { email: normalizedEmail }, select: { id: true } })) {
    throw new ConflictError("An account with this email already exists");
  }

  const linkedDoctorIds = role === "NURSE" ? [...new Set((doctorIds || []).map(Number))] : [];
  if (role === "NURSE") {
    const doctors = await prisma.user.count({ where: { id: { in: linkedDoctorIds }, role: "DOCTOR" } });
    if (linkedDoctorIds.length === 0 || doctors !== linkedDoctorIds.length) {
      throw new ValidationError("Every doctor chosen for a nurse must be an existing doctor account");
    }
  }

  const user = await prisma.user.create({
    data: {
      fullName,
      email: normalizedEmail,
      password: await bcrypt.hash(password, 10),
      phoneNumber,
      hospital,
      role,
      ...(linkedDoctorIds.length ? { nurseLinks: { create: linkedDoctorIds.map((doctorId) => ({ doctorId })) } } : {}),
    },
    select: {
      id: true, fullName: true, email: true, phoneNumber: true, hospital: true, role: true, createdAt: true,
      nurseLinks: { select: { doctor: { select: { id: true, fullName: true } } } },
    },
  });

  logger.info("Staff account created", { userId: user.id, role });
  return sanitizeUser(user);
};

const profileSelect = {
  id: true,
  fullName: true,
  email: true,
  phoneNumber: true,
  hospital: true,
  role: true,
  doctorProfile: {
    select: { id: true, specialization: true, licenceNumber: true },
  },
  receptionistProfile: {
    select: { id: true },
  },
  createdAt: true,
};

/**
 * Update authenticated doctor's fullName, phoneNumber, and/or password.
 * Password change requires currentPassword and newPassword.
 */
async function updateDoctorAccount(userId, { fullName, phoneNumber, currentPassword, newPassword }) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, password: true, role: true },
  });

  if (!user || user.role !== "DOCTOR") {
    throw new UnauthorizedError("Doctor account not found");
  }

  const data = {};

  if (fullName !== undefined) {
    data.fullName = String(fullName).trim();
  }
  if (phoneNumber !== undefined) {
    data.phoneNumber = String(phoneNumber).trim();
  }

  if (newPassword !== undefined && newPassword !== null && String(newPassword).length > 0) {
    if (!currentPassword || String(currentPassword).length === 0) {
      throw new ValidationError("Current password is required to set a new password");
    }
    const match = await bcrypt.compare(String(currentPassword), user.password);
    if (!match) {
      throw new ValidationError("Current password is incorrect");
    }
    data.password = await bcrypt.hash(String(newPassword), 10);
  }

  if (Object.keys(data).length === 0) {
    throw new ValidationError("No changes to save");
  }

  const updated = await prisma.user.update({
    where: { id: userId },
    data,
    select: profileSelect,
  });

  logger.info("Doctor account updated", { userId });
  return sanitizeUser(updated);
}

module.exports = {
  login,
  createDoctorUser,
  createReceptionistUser,
  createStaffUser,
  updateDoctorAccount,
};

