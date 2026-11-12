import { httpRequest } from "../../../services/httpClient";

export async function listPatients(token) {
  return await httpRequest("/patients", {
    method: "GET",
    token,
  });
}

