import { httpRequest } from "../../../services/httpClient";

export async function listMyAssignedPatients(token) {
  return await httpRequest("/patients/my", {
    method: "GET",
    token,
  });
}

