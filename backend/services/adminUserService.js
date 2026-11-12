const bcrypt = require("bcryptjs");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { revokeUserSessions } = require("./sessionService");
const { ConflictError, ValidationError } = require("../utils/errors");

function sanitizeUser(user) {
  if (!user) return null;
  // prisma select excludes password in our queries; keep defensive anyway
  // eslint-disable-next-line no-unused-vars
  const { password, ...safe } = user;
  return safe;
}

async function listUsers({ role } = {}) {
  const where = {};
  if (role) where.role = role;

  const users = await prisma.user.findMany({
    where,
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNumber: true,
      hospital: true,
      role: true,
      doctorProfile: {
        select: { id: true, specialization: true, licenceNumber: true },
      },
      receptionistProfile: { select: { id: true } },
      createdAt: true,
      updatedAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 500,
  });

  return users.map(sanitizeUser);
}

async function getUserById(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      fullName: true,
      email: true,
      phoneNumber: true,
      hospital: true,
      role: true,
      doctorProfile: {
        select: { id: true, specialization: true, licenceNumber: true },
      },
      receptionistProfile: { select: { id: true } },
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!user) throw new ValidationError("User not found");
  return sanitizeUser(user);
}

async function updateUser(userId, payload) {
  const existing = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      email: true,
      doctorProfileId: true,
      receptionistProfileId: true,
    },
  });

  if (!existing) throw new ValidationError("User not found");
  if (existing.role === "SYSTEM_ADMIN") {
    throw new ValidationError("System admin user cannot be edited via this endpoint");
  }

  // Email uniqueness check (if changed)
  if (payload.email && payload.email !== existing.email) {
    const dup = await prisma.user.findUnique({ where: { email: payload.email } });
    if (dup) throw new ConflictError("An account with this email already exists");
  }

  const data = {};
  if (payload.fullName) data.fullName = payload.fullName;
  if (payload.email) data.email = payload.email;
  if (payload.phoneNumber) data.phoneNumber = payload.phoneNumber;
  if (payload.hospital) data.hospital = payload.hospital;
  if (payload.password) data.password = await bcrypt.hash(payload.password, 10);

  const tx = [];
  tx.push(
    prisma.user.update({
      where: { id: userId },
      data,
    }),
  );

  if (existing.role === "DOCTOR") {
    if (!payload.specialization && !payload.licenceNumber) {
      // no profile change requested
    } else {
      if (!existing.doctorProfileId) {
        throw new ValidationError("Doctor profile is missing for this user");
      }

      // Licence number uniqueness check (if provided)
      if (payload.licenceNumber) {
        const dupLicence = await prisma.doctorProfile.findUnique({
          where: { licenceNumber: payload.licenceNumber },
          select: { id: true },
        });
        if (dupLicence && dupLicence.id !== existing.doctorProfileId) {
          throw new ConflictError("Licence number is already in use");
        }
      }

      tx.push(
        prisma.doctorProfile.update({
          where: { id: existing.doctorProfileId },
          data: {
            ...(payload.specialization ? { specialization: payload.specialization } : {}),
            ...(payload.licenceNumber ? { licenceNumber: payload.licenceNumber } : {}),
          },
        }),
      );
    }
  }

  if (existing.role === "RECEPTIONIST") {
    // no receptionist profile fields yet (kept for future)
  }

  await prisma.$transaction(tx);

  // a reset password or changed email must not leave earlier sessions (possibly an intruder's) alive
  if (data.password || data.email) {
    await revokeUserSessions(userId);
    await prisma.loginFailure.deleteMany({ where: { userId } });
  }

  logger.info("User updated by system admin", { userId });
  return await getUserById(userId);
}

async function deleteUser(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      role: true,
      doctorProfileId: true,
      receptionistProfileId: true,
      _count: {
        select: {
          patientsAssigned: true,
          patientsCreated: true,
          labDocumentsUploaded: true,
        },
      },
    },
  });

  if (!user) throw new ValidationError("User not found");
  if (user.role === "SYSTEM_ADMIN") {
    throw new ValidationError("System admin user cannot be deleted");
  }

  if (user.role === "DOCTOR" && user._count.patientsAssigned > 0) {
    throw new ValidationError(
      "Cannot delete doctor: there are patients assigned to this doctor",
    );
  }

  if (user.role === "RECEPTIONIST" && user._count.patientsCreated > 0) {
    throw new ValidationError(
      "Cannot delete receptionist: this receptionist created patient records",
    );
  }

  if (user.role === "RECEPTIONIST" && user._count.labDocumentsUploaded > 0) {
    throw new ValidationError(
      "Cannot delete receptionist: this receptionist uploaded lab reports",
    );
  }

  await prisma.$transaction(async (tx) => {
    // Clear FK to profile then delete profile if it exists
    if (user.doctorProfileId) {
      await tx.user.update({
        where: { id: user.id },
        data: { doctorProfileId: null },
      });
      await tx.doctorProfile.delete({ where: { id: user.doctorProfileId } });
    }

    if (user.receptionistProfileId) {
      await tx.user.update({
        where: { id: user.id },
        data: { receptionistProfileId: null },
      });
      await tx.receptionistProfile.delete({
        where: { id: user.receptionistProfileId },
      });
    }

    await tx.user.delete({ where: { id: user.id } });
  });

  logger.info("User deleted by system admin", { userId });
  return { id: userId };
}

module.exports = {
  listUsers,
  getUserById,
  updateUser,
  deleteUser,
};

