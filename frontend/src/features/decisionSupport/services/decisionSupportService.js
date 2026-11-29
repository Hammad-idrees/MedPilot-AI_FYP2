import { httpRequest } from "../../../services/httpClient";

const get = (path, token) => httpRequest(`/decision-support${path}`, { method: "GET", token });
const post = (path, token, body) => httpRequest(`/decision-support${path}`, { method: "POST", token, body });

export const listCalculators = (token) => get("/calculators", token);
export const runCalculator = (token, id, inputs) => post(`/calculators/${encodeURIComponent(id)}`, token, { inputs });
export const getCalculatorInputs = (token, patientId) => get(`/patients/${encodeURIComponent(patientId)}/calculator-inputs`, token);

export const listGuidelines = (token) => get("/guidelines", token);
export const getTreatmentPlan = (token, patientId, selection) => post(`/patients/${encodeURIComponent(patientId)}/treatment-plan`, token, selection);
// Average effect of each regimen of a guideline for this patient (read-only, no AI, not billed)
export const getTreatmentComparison = (token, patientId, selection) => post(`/patients/${encodeURIComponent(patientId)}/treatment-comparison`, token, selection);
// AI (billed per call, so only on the doctor's click): which approved regimen fits, and a suggestion when no guideline applies
export const getTreatmentAdvice = (token, patientId, selection) => post(`/patients/${encodeURIComponent(patientId)}/treatment-advice`, token, selection);
export const suggestTreatment = (token, patientId, selection) => post(`/patients/${encodeURIComponent(patientId)}/treatment-suggestion`, token, selection);

export const getLabInterpretation = (token, patientId) => get(`/patients/${encodeURIComponent(patientId)}/lab-interpretation`, token);
// AI explanation of all the results together (billed: only on the doctor's click)
export const explainLabsWithAi = (token, patientId) => post(`/patients/${encodeURIComponent(patientId)}/lab-interpretation/ai`, token, {});
