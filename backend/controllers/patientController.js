const patientService = require("../services/patientService");

const createPatient = async (req, res, next) => {
  try {
    const patient = await patientService.createPatient(req.user.id, req.body);
    res.status(201).json({
      message: "Patient created successfully",
      patient,
    });
  } catch (error) {
    next(error);
  }
};

const assignPatientToDoctor = async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    const doctorId = Number(req.body.doctorId);
    const patient = await patientService.assignPatientToDoctor(
      req.user.id,
      patientId,
      doctorId,
    );
    res.json({
      message: "Patient assigned successfully",
      patient,
    });
  } catch (error) {
    next(error);
  }
};

const listPatients = async (req, res, next) => {
  try {
    const patients = await patientService.listPatients();
    res.json({ patients });
  } catch (error) {
    next(error);
  }
};

const listMyAssignedPatients = async (req, res, next) => {
  try {
    const patients = await patientService.listAssignedPatientsForDoctor(req.user.id);
    res.json({ patients });
  } catch (error) {
    next(error);
  }
};

const listNursePatients = async (req, res, next) => {
  try {
    const patients = await patientService.listPatientsForNurse(req.user.id);
    res.json({ patients });
  } catch (error) {
    next(error);
  }
};

const getPatientById = async (req, res, next) => {
  try {
    const patient = await patientService.getPatientById(req.params.id);
    res.json({ patient });
  } catch (error) {
    next(error);
  }
};

const updatePatient = async (req, res, next) => {
  try {
    const patient = await patientService.updatePatient(
      req.user.id,
      req.params.id,
      req.body,
    );
    res.json({ message: "Patient updated successfully", patient });
  } catch (error) {
    next(error);
  }
};

const removePatientAssignment = async (req, res, next) => {
  try {
    const patient = await patientService.removePatientAssignment(
      req.user.id,
      req.params.id,
    );
    res.json({ message: "Assignment removed successfully", patient });
  } catch (error) {
    next(error);
  }
};

const deletePatient = async (req, res, next) => {
  try {
    const patientId = Number(req.params.id);
    await patientService.deletePatient(req.user.id, patientId);
    res.json({ message: "Patient deleted successfully" });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  createPatient,
  getPatientById,
  updatePatient,
  assignPatientToDoctor,
  removePatientAssignment,
  listPatients,
  listMyAssignedPatients,
  listNursePatients,
  deletePatient,
};

