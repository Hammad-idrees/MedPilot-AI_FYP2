import { getBaseUrl, HttpError, httpRequest } from "../../../services/httpClient";

export function extractLabReport(token, { file, patientId }) {
  const form = new FormData();
  form.append("file", file);
  form.append("patientId", String(patientId));
  return httpRequest("/lab-reports/extract", { method: "POST", token, body: form });
}

export const verifyLabReport = (token, reportId, payload) =>
  httpRequest(`/lab-reports/${reportId}`, { method: "PUT", token, body: payload });

export const deleteLabReport = (token, reportId) =>
  httpRequest(`/lab-reports/${reportId}`, { method: "DELETE", token });

// The file endpoint needs the Authorization header, so it can't be a plain link.
export async function fetchLabReportFile(token, reportId) {
  const res = await fetch(`${getBaseUrl()}/lab-reports/${reportId}/file`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const data = await res.json().catch(() => null);
    throw new HttpError(data?.message || `Could not load file (${res.status})`, res.status, data);
  }
  return res.blob();
}
