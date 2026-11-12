import { getBaseUrl, HttpError, httpRequest } from "../../../services/httpClient";

// aiMode: "off" (OCR only), "text" (AI clean-up of the OCR text) or "vision" (AI second reader). The AI ones are billed.
export function extractLabReport(token, { file, patientId, aiMode = "off" }) {
  const form = new FormData();
  form.append("file", file);
  form.append("patientId", String(patientId));
  if (aiMode && aiMode !== "off") form.append("aiMode", aiMode);
  return httpRequest("/lab-reports/extract", { method: "POST", token, body: form });
}

/** Whether this server offers the AI reader: { available, modes } */
export const getAiReaderStatus = (token) => httpRequest("/lab-reports/ai-status", { token });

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
