const prisma = require("../utils/prisma");

async function getAdminStats() {
  const [totalPatients, totalDoctors, totalReceptionists] = await Promise.all([
    prisma.patient.count(),
    prisma.user.count({ where: { role: "DOCTOR" } }),
    prisma.user.count({ where: { role: "RECEPTIONIST" } }),
  ]);

  return {
    totalPatients,
    totalDoctors,
    totalReceptionists,
  };
}

module.exports = {
  getAdminStats,
};

