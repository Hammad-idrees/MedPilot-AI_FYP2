import { httpDownload, httpRequest } from "../../../services/httpClient";

export async function runSafetyCheck(token, payload) {
  return await httpRequest("/medication-safety/check", {
    method: "POST",
    token,
    body: payload,
  });
}

// AI check of the drugs the rules do not recognise (billed: only on the doctor's click). Same payload as the safety check.
export const aiCheckDrugs = (token, payload) => httpRequest("/medication-safety/ai-check", { method: "POST", token, body: payload });

export const downloadPrescriptionPdf =(token, prescriptionId) =>
  httpDownload(`/medication-safety/prescriptions/${prescriptionId}/pdf`, { token });

export const getDrugLabel = (token, drug) =>
  httpRequest(`/medication-safety/label?drug=${encodeURIComponent(drug)}`, { method: "GET", token });
