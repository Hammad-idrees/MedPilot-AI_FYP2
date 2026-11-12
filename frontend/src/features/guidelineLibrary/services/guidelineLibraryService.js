import { httpRequest } from "../../../services/httpClient";

const base = "/guideline-library";

export const listLibrary = (token) => httpRequest(base, { token });
export const getVersion = (token, id) => httpRequest(`${base}/${encodeURIComponent(id)}`, { token });
// calls the AI (billed): only on the doctor's click
export const draftWithAi = (token, body) => httpRequest(`${base}/drafts`, { method: "POST", token, body });
export const reviseGuideline = (token, slug) => httpRequest(`${base}/revise/${encodeURIComponent(slug)}`, { method: "POST", token });
export const updateDraft = (token, id, content) => httpRequest(`${base}/${encodeURIComponent(id)}`, { method: "PUT", token, body: { content } });
export const approveVersion = (token, id, body) => httpRequest(`${base}/${encodeURIComponent(id)}/approve`, { method: "POST", token, body });
export const rejectVersion = (token, id, reviewNote) => httpRequest(`${base}/${encodeURIComponent(id)}/reject`, { method: "POST", token, body: { reviewNote } });
export const retireVersion = (token, id, reviewNote) => httpRequest(`${base}/${encodeURIComponent(id)}/retire`, { method: "POST", token, body: { reviewNote } });
