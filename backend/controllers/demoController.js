const prisma = require("../utils/prisma");
const clinicalDataService = require("../services/clinicalDataService");
const { ageInYears } = require("../utils/labFlagging");

const listPatients = async (req, res, next) => {
  try {
    const rows = await prisma.patient.findMany({
      where: { isDemo: true },
      select: { id: true, fullName: true, dateOfBirth: true, gender: true },
      orderBy: { id: "asc" },
      take: 200,
    });
    res.json({
      patients: rows.map(({ dateOfBirth, ...patient }) => ({ ...patient, age: ageInYears(dateOfBirth) })),
    });
  } catch (error) {
    next(error);
  }
};

const getOverview = async (req, res, next) => {
  try {
    res.json(await clinicalDataService.getPatientOverview(req.user, req.params.patientId));
  } catch (error) {
    next(error);
  }
};

module.exports = { listPatients, getOverview };
