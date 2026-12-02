const bcrypt = require("bcryptjs");
const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { revokeUserSessions } = require("./sessionService");
const { ConflictError, ValidationError } = require("../utils/errors");

const nurseLinksSelect = { select: { doctor: { select: { id: true, fullName: true } } } };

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
      nurseLinks: nurseLinksSelect,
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
      nurseLinks: nurseLinksSelect,
      createdAt: true,
      updatedAt: true,
    },
  });

  if (!user) throw new ValidationError("User not found");
  return sanitizeUser(user);
}

/** Replaces the set of doctors a nurse works for. The nurse then sees exactly those doctors' assigned patients. */
async function setNurseDoctors(nurseId, doctorIds) {
  const nurse = await prisma.user.findUnique({ where: { id: nurseId }, select: { id: true, role: true } });
  if (!nurse) throw new ValidationError("User not found");
  if (nurse.role !== "NURSE") throw new ValidationError("Only a nurse account can be linked to doctors");

  const wanted = [...new Set(doctorIds.map(Number))];
  if (wanted.length === 0) throw new ValidationError("Choose at least one doctor for a nurse");
  const found = await prisma.user.count({ where: { id: { in: wanted }, role: "DOCTOR" } });
  if (found !== wanted.length) throw new ValidationError("Every doctor chosen for a nurse must be an existing doctor account");

  await prisma.$transaction([
    prisma.nurseDoctorLink.deleteMany({ where: { nurseId, doctorId: { notIn: wanted } } }),
    prisma.nurseDoctorLink.createMany({ data: wanted.map((doctorId) => ({ nurseId, doctorId })), skipDuplicates: true }),
  ]);

  logger.info("Nurse doctors set", { nurseId, doctorIds: wanted });
  return getUserById(nurseId);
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
          vitalsRecorded: true,
          labReportsEntered: true,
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

  if (user.role === "NURSE" && (user._count.vitalsRecorded > 0 || user._count.labReportsEntered > 0)) {
    throw new ValidationError("Cannot delete nurse: this nurse has recorded vitals or lab results, which must keep their author");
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
  setNurseDoctors,
  deleteUser,
};

