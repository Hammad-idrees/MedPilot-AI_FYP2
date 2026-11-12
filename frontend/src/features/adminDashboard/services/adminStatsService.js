import { httpRequest } from "../../../services/httpClient";

export async function getAdminStats(token) {
  return await httpRequest("/admin/stats", {
    method: "GET",
    token,
  });
}

export async function getDailyRegistrations(token) {
  return await httpRequest("/admin/daily-registrations", {
    method: "GET",
    token,
  });
}

