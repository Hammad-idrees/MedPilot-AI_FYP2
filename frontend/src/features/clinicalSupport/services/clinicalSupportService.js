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

// The optional AI explanation: the same case, read by the AI together with the statistical model's result.
export async function requestAiExplanation(token, payload) {
  return await httpRequest("/clinical-support/diagnosis/ai-explanation", {
    method: "POST",
    token,
    body: payload,
  });
}

export async function getAiExplanationStatus(token) {
  return await httpRequest("/clinical-support/diagnosis/ai-explanation/status", { method: "GET", token });
}

export async function getDiagnosisModelCard(token) {
  return await httpRequest("/clinical-support/diagnosis/model-card", { method: "GET", token });
}

// Disease radar: local outbreak activity per city (WHO, NIH Pakistan / news read by Claude, weather, MedPilot's own cases).
export async function getOutbreakCities(token) {
  return await httpRequest("/outbreak/cities", { method: "GET", token });
}

export async function getOutbreakRadar(token, city) {
  return await httpRequest(`/outbreak/${encodeURIComponent(city)}`, { method: "GET", token });
}

// The city's radar day by day (last 6 weeks), for the trend chart.
export async function getOutbreakHistory(token, city) {
  return await httpRequest(`/outbreak/${encodeURIComponent(city)}/history`, { method: "GET", token });
}

// Doctors: gather every source now (up to a minute; Claude web search, billed per use, at most once per city per 12 h).
// { claude: false } refreshes the free sources only (no cost).
export async function refreshOutbreakRadar(token, city, { claude = true } = {}) {
  return await httpRequest(`/outbreak/${encodeURIComponent(city)}/refresh`, { method: "POST", token, body: { claude } });
}

// Diagnosis 2.0 evidence review: StatPearls passages and MedGemma's review, checked sentence by sentence. Slow (MedGemma
// runs on a cloud GPU: ~30 s when warm, several minutes on a cold start), so it runs only when the doctor asks.
export async function requestEvidenceReview(token, payload) {
  return await httpRequest("/clinical-support/diagnosis/evidence-review", {
    method: "POST",
    token,
    body: payload,
  });
}
