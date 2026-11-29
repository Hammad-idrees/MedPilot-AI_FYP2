import { httpDownload, httpRequest } from "../../../services/httpClient";

const base = "/clinical-data";

export const fetchOverview = (token, patientId) =>
  httpRequest(`${base}/patient/${patientId}/overview`, { token });

export const fetchLabTrend = (token, patientId, testCode) =>
  httpRequest(`${base}/patient/${patientId}/labs/trend?testCode=${encodeURIComponent(testCode)}`, { token });

export const fetchVitals = (token, patientId) =>
  httpRequest(`${base}/patient/${patientId}/vitals`, { token });

export const fetchLabReports = (token, patientId) =>
  httpRequest(`${base}/patient/${patientId}/labs`, { token });

export const fetchReferenceRanges =(token) => httpRequest(`${base}/reference-ranges`, { token });

export const createVitals = (token, payload) =>
  httpRequest(`${base}/vitals`, { method: "POST", token, body: payload });

export const createLabReport = (token, payload) =>
  httpRequest(`${base}/labs`, { method: "POST", token, body: payload });

export const createVisit = (token, payload) =>
  httpRequest(`${base}/visits`, { method: "POST", token, body: payload });

// PDF of the latest diagnosis, visit and prescription. Resolves with a Blob.
export const downloadConsultationNote = (token, patientId) =>
  httpDownload(`${base}/patient/${patientId}/consultation-note`, { token });
