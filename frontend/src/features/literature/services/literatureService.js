import { httpRequest } from "../../../services/httpClient";

export function searchLiterature(token, { q, filter = "none", limit = 10 }) {
  const params = new URLSearchParams({ q, limit: String(limit) });
  if (filter && filter !== "none") params.set("filter", filter);
  return httpRequest(`/literature/search?${params}`, { method: "GET", token });
}

// Cited answer from the literature library; can take up to a minute on the first request (models load).
export function askLiterature(token, { question, allowPubmed = true }) {
  return httpRequest("/literature/ask", { method: "POST", token, body: { question, allowPubmed } });
}
