const patientRecordService = require("../services/patientRecordService");

const saveDiagnosis = async (req, res, next) => {
  try {
    const report = await patientRecordService.saveDiagnosisReport(req.user.id, req.body);
    res.status(201).json({ report });
  } catch (err) {
    next(err);
  }
};

const savePrescription = async (req, res, next) => {
  try {
    const record = await patientRecordService.savePrescriptionRecord(req.user.id, req.body);
    res.status(201).json({ record });
  } catch (err) {
    next(err);
  }
};

const saveXray = async (req, res, next) => {
  try {
    const report = await patientRecordService.saveXrayReport(req.user.id, req.body);
    res.status(201).json({ report });
  } catch (err) {
    next(err);
  }
};

const getPatientRecords = async (req, res, next) => {
  try {
    const data = await patientRecordService.getPatientRecords(
      req.user.id,
      Number(req.params.patientId),
    );
    res.json(data);
  } catch (err) {
    next(err);
  }
};

module.exports = { saveDiagnosis, savePrescription, saveXray, getPatientRecords };
