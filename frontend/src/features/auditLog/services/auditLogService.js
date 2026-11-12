import { httpRequest } from "../../../services/httpClient";

export async function listAuditLogs(token, filters = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== null && String(value).trim() !== "") params.set(key, String(value).trim());
  }
  const qs = params.toString();
  return await httpRequest(`/admin/audit-logs${qs ? `?${qs}` : ""}`, { method: "GET", token });
}
