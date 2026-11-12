const labReportService = require("../services/labReportService");

const extract = async (req, res, next) => {
  try {
    const report = await labReportService.extractReport(req.user.id, Number(req.body.patientId), req.file, { aiMode: req.body.aiMode });
    res.status(201).json({ report });
  } catch (error) {
    next(error);
  }
};

const aiStatus = (req, res) => res.json(labReportService.aiReaderStatus());

const verify = async (req, res, next) => {
  try {
    const { report, clinical } = await labReportService.verifyReport(Number(req.params.id), {
      patientId: req.body.patientId != null ? Number(req.body.patientId) : undefined,
      metadata: req.body.metadata,
      rows: req.body.rows,
      verifiedById: req.user.id,
    });
    res.json({ message: "Lab report saved to patient record", report, clinical });
  } catch (error) {
    next(error);
  }
};

const listForPatient = async (req, res, next) => {
  try {
    const reports = await labReportService.listForPatient(req.user, Number(req.params.patientId), req.query.status);
    res.json({ reports });
  } catch (error) {
    next(error);
  }
};

const getFile = async (req, res, next) => {
  try {
    const file = await labReportService.getReportFile(req.user, Number(req.params.id));
    res.type(file.mimeType);
    res.setHeader("Content-Disposition", `inline; filename="${encodeURIComponent(file.originalFileName)}"`);
    res.send(file.buffer);
  } catch (error) {
    next(error);
  }
};

const remove = async (req, res, next) => {
  try {
    await labReportService.deleteReport(Number(req.params.id));
    res.json({ message: "Lab report deleted" });
  } catch (error) {
    next(error);
  }
};

module.exports = { aiStatus, extract, verify, listForPatient, getFile, remove };
