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

export const fetchTrajectories = (token, patientId) => httpRequest(`${base}/patients/${patientId}/trajectories`, { token });

export const fetchCareGaps = (token, patientId) => httpRequest(`${base}/patients/${patientId}/care-gaps`, { token });

// One open follow-up per patient and care gap: asking again returns the existing one with `created: false`.
export const createCareGapFollowUp = (token, patientId, ruleId) =>
  httpRequest(`${base}/patients/${patientId}/care-gaps/follow-up`, { method: "POST", token, body: { ruleId } });

export const fetchTriage = (token) => httpRequest(`${base}/cohort/triage`, { token });
