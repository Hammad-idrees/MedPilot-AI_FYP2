const prisma = require("../utils/prisma");

async function listDoctors() {
  return await prisma.user.findMany({
    where: { role: "DOCTOR" },
    select: {
      id: true,
      fullName: true,
      email: true,
      hospital: true,
      doctorProfile: {
        select: {
          specialization: true,
        },
      },
    },
    orderBy: { fullName: "asc" },
  });
}

module.exports = {
  listDoctors,
};

