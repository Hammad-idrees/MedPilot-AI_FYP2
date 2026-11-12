import { httpRequest } from "../../../services/httpClient";

const base = "/decision-support/interviews";

export const listInterviews = (token) => httpRequest(base, { token });
export const getInterview = (token, id) => httpRequest(`${base}/${encodeURIComponent(id)}`, { token });
export const summarizeInterview = (token, id, answers) =>
  httpRequest(`${base}/${encodeURIComponent(id)}/summary`, { method: "POST", token, body: { answers } });
