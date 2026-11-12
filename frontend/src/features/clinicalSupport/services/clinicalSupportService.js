import { httpRequest } from "../../../services/httpClient";

export async function getPatientDifferential(token, patientId) {
  return await httpRequest(`/clinical-support/patients/${patientId}/differential`, {
    method: "GET",
    token,
  });
}

export async function runClinicalDiagnosis(token, payload) {
  return await httpRequest("/clinical-support/diagnosis", {
    method: "POST",
    token,
    body: payload,
  });
}
