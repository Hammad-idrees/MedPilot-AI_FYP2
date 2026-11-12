import { httpRequest } from "../../../services/httpClient";

export async function createPatient(token, payload) {
  return await httpRequest("/patients", {
    method: "POST",
    token,
    body: payload,
  });
}

export async function fetchPatientById(token, patientId) {
  return await httpRequest(`/patients/${patientId}`, {
    method: "GET",
    token,
  });
}

export async function updatePatient(token, patientId, payload) {
  return await httpRequest(`/patients/${patientId}`, {
    method: "PUT",
    token,
    body: payload,
  });
}

export async function assignPatient(token, patientId, doctorId) {
  return await httpRequest(`/patients/${patientId}/assign`, {
    method: "PUT",
    token,
    body: { doctorId },
  });
}

export async function unassignPatient(token, patientId) {
  return await httpRequest(`/patients/${patientId}/assign`, {
    method: "DELETE",
    token,
  });
}

export async function deletePatient(token, patientId) {
  return await httpRequest(`/patients/${patientId}`, {
    method: "DELETE",
    token,
  });
}

