const prisma = require("../utils/prisma");
const medicationSafetyService = require("../services/medicationSafetyService");
const { renderPrescriptionPdf } = require("../services/prescriptionPdfService");
const drugLabelService = require("../services/drugLabelService");
const medicationAiService = require("../services/medicationAiService");
const { ForbiddenError, NotFoundError } = require("../utils/errors");

const check = async (req, res, next) => {
  try {
    const { result } = await medicationSafetyService.checkPrescription(req.user.id, req.body);
    res.json({ result });
  } catch (err) {
    next(err);
  }
};

// AI check of the drugs the rules do not recognise (billed: only on the doctor's click)
const aiDrugCheck = async (req, res, next) => {
  try {
    res.json(await medicationAiService.checkUnknownDrugs(req.user.id, req.body));
  } catch (err) {
    next(err);
  }
};

const drugLabel = async (req, res, next) => {
  try {
    res.json(await drugLabelService.lookup(req.query.drug));
  } catch (err) {
    next(err);
  }
};

const prescriptionPdf = async (req, res, next) => {
  try {
    const record = await prisma.prescriptionRecord.findUnique({
      where: { id: Number(req.params.id) },
      include: { patient: true, doctor: { select: { fullName: true, hospital: true } } },
    });
    if (!record) throw new NotFoundError("Prescription not found");
    if (record.doctorId !== req.user.id) throw new ForbiddenError("You can only print your own prescriptions");

    const pdf = await renderPrescriptionPdf({ record, patient: record.patient, doctor: record.doctor });
    res
      .status(200)
      .set({
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="prescription-${record.id}.pdf"`,
        "Content-Length": pdf.length,
        "Cache-Control": "no-store",
      })
      .send(pdf);
  } catch (err) {
    next(err);
  }
};

module.exports = { check, aiDrugCheck, drugLabel, prescriptionPdf };
