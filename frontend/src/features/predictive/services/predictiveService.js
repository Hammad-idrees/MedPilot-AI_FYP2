import { httpRequest } from "../../../services/httpClient";

const base = "/predictive";

export const fetchCohort = (token) => httpRequest(`${base}/cohort`, { token });

export const fetchInputs = (token, patientId) => httpRequest(`${base}/patients/${patientId}/inputs`, { token });

export const runAssessment = (token, patientId, overrides) =>
  httpRequest(`${base}/patients/${patientId}/assess`, { method: "POST", token, body: { overrides } });

export const fetchHistory = (token, patientId) => httpRequest(`${base}/patients/${patientId}/history`, { token });

export const fetchModelCards = (token) => httpRequest(`${base}/models`, { token });

export const runWhatIf = (token, patientId, changes) =>
  httpRequest(`${base}/patients/${patientId}/what-if`, { method: "POST", token, body: { changes } });

export const fetchRiskProfile = (token, patientId) => httpRequest(`${base}/patients/${patientId}/profile`, { token });

// `changes` holds only risk profile fields; null clears a field.
export const saveRiskProfile = (token, patientId, changes) =>
  httpRequest(`${base}/patients/${patientId}/profile`, { method: "PUT", token, body: changes });

// The three published scores from the current record and profile, with stale flags. No model run, nothing saved.
export const fetchPublishedScores = (token, patientId) => httpRequest(`${base}/patients/${patientId}/published-scores`, { token });

export const fetchTrajectories = (token, patientId) => httpRequest(`${base}/patients/${patientId}/trajectories`, { token });

export const fetchCareGaps = (token, patientId) => httpRequest(`${base}/patients/${patientId}/care-gaps`, { token });

// One open follow-up per patient and care gap: asking again returns the existing one with `created: false`.
export const createCareGapFollowUp = (token, patientId, ruleId) =>
  httpRequest(`${base}/patients/${patientId}/care-gaps/follow-up`, { method: "POST", token, body: { ruleId } });

export const fetchTriage = (token) => httpRequest(`${base}/cohort/triage`, { token });

// Which missing or stale inputs would change the picture most. Calls the model service several times, so load it only on request.
export const fetchNextTests = (token, patientId) => httpRequest(`${base}/patients/${patientId}/next-tests`, { token });

// Recent prescriptions joined with structured results: prompts to review, never instructions.
export const fetchMedicationRisks = (token, patientId) => httpRequest(`${base}/patients/${patientId}/medication-risks`, { token });

// Aggregates for a doctor's own patients, or the whole clinic for an administrator (small groups hidden).
export const fetchDashboard = (token) => httpRequest(`${base}/dashboard`, { token });

// ---- clinic settings, shadow-mode performance and local recalibration (administrators change them) ----

export const fetchRiskSettings = (token) => httpRequest(`${base}/settings`, { token });

// `change` holds a required `reason` and any of bands, careGapIntervals, followUpWindowDays, expectedVersion.
export const saveRiskSettings = (token, change) => httpRequest(`${base}/settings`, { method: "PUT", token, body: change });

export const fetchSettingsHistory = (token) => httpRequest(`${base}/settings/history`, { token });

export const fetchPerformance = (token) => httpRequest(`${base}/performance`, { token });

export const fetchRecalibration = (token) => httpRequest(`${base}/recalibration`, { token });

export const proposeRecalibration = (token, condition) => httpRequest(`${base}/recalibration/propose`, { method: "POST", token, body: { condition } });

export const activateRecalibration = (token, id) => httpRequest(`${base}/recalibration/${id}/activate`, { method: "POST", token, body: { confirm: true } });

export const retireRecalibration = (token, id, notes) => httpRequest(`${base}/recalibration/${id}/retire`, { method: "POST", token, body: notes ? { notes } : {} });
