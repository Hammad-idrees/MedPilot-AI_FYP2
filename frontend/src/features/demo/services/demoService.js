import { httpRequest } from "../../../services/httpClient";

export async function listDemoPatients(token) {
  return await httpRequest("/demo/patients", { method: "GET", token });
}

export async function getDemoOverview(token, patientId) {
  return await httpRequest(`/demo/patients/${encodeURIComponent(patientId)}/overview`, { method: "GET", token });
}
