import { httpRequest } from "../../../services/httpClient";

export function searchLiterature(token, { q, filter = "none", limit = 10 }) {
  const params = new URLSearchParams({ q, limit: String(limit) });
  if (filter && filter !== "none") params.set("filter", filter);
  return httpRequest(`/literature/search?${params}`, { method: "GET", token });
}
