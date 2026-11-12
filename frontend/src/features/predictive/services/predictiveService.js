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
