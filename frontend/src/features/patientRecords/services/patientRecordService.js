import { httpRequest } from "../../../services/httpClient";

export const saveDiagnosis = (token, payload) =>
  httpRequest("/patient-records/diagnosis", { method: "POST", token, body: payload });

export const savePrescription = (token, payload) =>
  httpRequest("/patient-records/prescription", { method: "POST", token, body: payload });

export const saveXray = (token, payload) =>
  httpRequest("/patient-records/xray", { method: "POST", token, body: payload });

export const fetchPatientRecords = (token, patientId) =>
  httpRequest(`/patient-records/patient/${patientId}`, { method: "GET", token });
