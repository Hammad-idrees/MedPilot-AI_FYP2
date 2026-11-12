const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { ConflictError } = require("../utils/errors");
const { ageInYears } = require("../utils/labFlagging");
const { deidentifyPatient } = require("../utils/deidentify");

const MAX_PATIENTS = 5000;
const DEFAULT_MIN_COHORT = 10;

const minCohort = () => {
  const n = Number.parseInt(process.env.RESEARCH_MIN_COHORT, 10);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_MIN_COHORT;
};

/**
 * De-identified dataset of every non-demo patient. Refuses to export when the cohort is smaller than
 * RESEARCH_MIN_COHORT, because a handful of patients is easy to re-identify from their values alone.
 */
async function buildDataset(user) {
  const patients = await prisma.patient.findMany({
    where: { isDemo: false },
    select: {
      id: true,
      gender: true,
      dateOfBirth: true,
      vitals: { orderBy: { recordedAt: "asc" } },
      labReports: { orderBy: { reportDate: "asc" }, include: { results: true } },
      riskAssessments: { orderBy: { createdAt: "asc" }, select: { results: true, topCategory: true, modelVersion: true, createdAt: true } },
    },
    orderBy: { id: "asc" },
    take: MAX_PATIENTS,
  });

  if (patients.length >= MAX_PATIENTS) {
    logger.warn("Research export hit the patient cap; the dataset is truncated", { cap: MAX_PATIENTS });
  }

  if (patients.length < minCohort()) {
    throw new ConflictError(
      `The export needs at least ${minCohort()} patients to protect privacy; the system has ${patients.length}.`,
    );
  }

  logger.info("Research dataset exported", { userId: user.id, patients: patients.length });

  return {
    generatedAt: new Date().toISOString().slice(0, 10),
    patientCount: patients.length,
    truncated: patients.length >= MAX_PATIENTS,
    notes:
      "De-identified: no names, contact details, CNIC, free text or system ids; ages in 5-year bands; dates as year-month.",
    subjects: patients.map((patient) =>
      deidentifyPatient({
        patient,
        ageYears: ageInYears(patient.dateOfBirth),
        vitals: patient.vitals,
        labReports: patient.labReports,
        riskAssessments: patient.riskAssessments,
      }),
    ),
  };
}

module.exports = { buildDataset };
