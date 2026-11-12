const prisma = require("../utils/prisma");
const logger = require("../utils/logger");
const { NotFoundError } = require("../utils/errors");
const { assertPatientAccess } = require("./clinicalDataService");
const { buildConsultationNote } = require("../utils/consultationNote");
const { renderConsultationNotePdf } = require("./consultationNotePdfService");

const ABNORMAL_FLAGS = ["LOW", "HIGH", "CRITICAL_LOW", "CRITICAL_HIGH"];
const ABNORMAL_LOOKBACK_DAYS = 180;
const ABNORMAL_FETCH = 40;
const DAY_MS = 24 * 60 * 60 * 1000;

// A record is chosen by id (which must belong to this patient, or it is treated as not found) or, when no
// id is given, the patient's most recent one. Every section prints its own date, so an older record is visible.
async function pick(model, patientId, id, orderBy) {
  if (id) {
    const record = await prisma[model].findFirst({ where: { id: Number(id), patientId } });
    if (!record) throw new NotFoundError("Record not found for this patient");
    return record;
  }
  return prisma[model].findFirst({ where: { patientId }, orderBy });
}

async function loadAbnormalResults(patientId, now) {
  const rows = await prisma.labResult.findMany({
    where: {
      flag: { in: ABNORMAL_FLAGS },
      labReport: { patientId, reportDate: { gte: new Date(now.getTime() - ABNORMAL_LOOKBACK_DAYS * DAY_MS) } },
    },
    include: { labReport: { select: { reportDate: true } } },
    orderBy: { labReport: { reportDate: "desc" } },
    take: ABNORMAL_FETCH,
  });
  return rows.map((r) => ({ ...r, reportDate: r.labReport.reportDate }));
}

async function generateConsultationNote(user, patientIdInput, { diagnosisId, visitId, prescriptionId } = {}, options) {
  await assertPatientAccess(user, patientIdInput);
  const patientId = Number(patientIdInput);
  const now = new Date();

  const [patient, doctor, vitals, diagnosis, visit, prescription, abnormalLabs] = await Promise.all([
    prisma.patient.findUnique({ where: { id: patientId } }),
    prisma.user.findUnique({ where: { id: user.id }, select: { fullName: true, hospital: true } }),
    prisma.vitals.findFirst({ where: { patientId }, orderBy: { recordedAt: "desc" } }),
    pick("diagnosisReport", patientId, diagnosisId, { createdAt: "desc" }),
    pick("visit", patientId, visitId, { visitDate: "desc" }),
    pick("prescriptionRecord", patientId, prescriptionId, { createdAt: "desc" }),
    loadAbnormalResults(patientId, now),
  ]);

  if (!diagnosis && !visit && !prescription) {
    throw new NotFoundError("There is no diagnosis, visit or prescription to put in a note yet");
  }

  const note = buildConsultationNote({ patient, doctor, vitals, diagnosis, visit, prescription, abnormalLabs, generatedAt: now });
  const pdf = await renderConsultationNotePdf(note, options);
  logger.info("Consultation note generated", {
    patientId,
    doctorId: user.id,
    sections: { diagnosis: Boolean(diagnosis), visit: Boolean(visit), prescription: Boolean(prescription) },
  });
  return pdf;
}

module.exports = { generateConsultationNote };
