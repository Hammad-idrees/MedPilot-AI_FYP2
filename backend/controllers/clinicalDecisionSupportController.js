const clinicalDecisionSupportService = require("../services/clinicalDecisionSupportService");

const getPatientDifferential = async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const support = await clinicalDecisionSupportService.getDifferentialForAssignedPatient(
      req.user.id,
      patientId,
    );
    res.json({ support });
  } catch (error) {
    next(error);
  }
};

const runDiagnosis = async (req, res, next) => {
  try {
    const support = await clinicalDecisionSupportService.runDiagnosisForAssignedPatient(
      req.user.id,
      req.body,
    );
    res.json({ support });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getPatientDifferential,
  runDiagnosis,
};
