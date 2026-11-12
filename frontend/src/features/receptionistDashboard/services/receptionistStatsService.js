import { httpRequest } from "../../../services/httpClient";

export async function getReceptionistStats(token) {
  return await httpRequest("/admin/receptionist-stats", {
    method: "GET",
    token,
  });
}

