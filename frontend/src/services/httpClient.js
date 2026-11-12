import { authStorage, SESSION_EXPIRED_EVENT, TOKENS_UPDATED_EVENT } from "../features/auth/utils/authStorage";

const DEFAULT_BASE_URL = "http://localhost:5000/api";

export function getBaseUrl() {
  return import.meta?.env?.VITE_API_BASE_URL || DEFAULT_BASE_URL;
}

function buildUrl(path) {
  return `${getBaseUrl()}${path.startsWith("/") ? path : `/${path}`}`;
}

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

export class HttpError extends Error {
  constructor(message, status, data) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

// ---- silent token refresh ----------------------------------------------------------------------
// Access tokens are short-lived. On a 401 for a signed-in request the client trades the refresh token
// for a new pair once (shared by concurrent requests) and retries. If the server rejects the refresh
// token the session is over; if the server cannot be reached nothing is cleared, so a flaky network
// does not sign anyone out.

let refreshInFlight = null;

async function refreshTokens() {
  const refreshToken = authStorage.getRefreshToken();
  if (!refreshToken) return "rejected";
  try {
    const res = await fetch(buildUrl("/auth/refresh"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken }),
    });
    if (res.status >= 500 || res.status === 429) return "unavailable";
    const data = res.ok ? await parseJsonSafe(res) : null;
    if (!data?.token || !data?.refreshToken) {
      // Another tab may have rotated the token a moment ago: if storage now holds a different refresh
      // token, that tab already renewed the session and this request can simply retry with it.
      const stored = authStorage.getRefreshToken();
      return stored && stored !== refreshToken ? "ok" : "rejected";
    }
    authStorage.setToken(data.token);
    authStorage.setRefreshToken(data.refreshToken);
    window.dispatchEvent(new Event(TOKENS_UPDATED_EVENT));
    return "ok";
  } catch {
    return "unavailable";
  }
}

function refreshOnce() {
  if (!refreshInFlight) {
    refreshInFlight = refreshTokens().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

// fetch with the bearer token; on 401 refresh once and retry. `token` is what the caller had in
// React state, which can be stale after a refresh, so storage wins when it has a newer one.
async function authedFetch(path, init, token) {
  const send = (bearer) =>
    fetch(buildUrl(path), {
      ...init,
      headers: { ...init.headers, ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    });

  const current = token ? authStorage.getToken() || token : null;
  const res = await send(current);
  if (res.status !== 401 || !token) return res;

  const outcome = await refreshOnce();
  if (outcome === "ok") return send(authStorage.getToken());
  if (outcome === "rejected") window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  return res;
}

export async function httpRequest(path, { method = "GET", body, token } = {}) {
  // FormData must go through untouched so fetch can set the multipart boundary itself.
  const isFormData = typeof FormData !== "undefined" && body instanceof FormData;
  const res = await authedFetch(
    path,
    {
      method,
      headers: isFormData ? {} : { "Content-Type": "application/json" },
      body: isFormData ? body : body ? JSON.stringify(body) : undefined,
    },
    token,
  );

  const data = await parseJsonSafe(res);

  if (!res.ok) {
    const message =
      (data && typeof data === "object" && data.message) ||
      `Request failed (${res.status})`;
    throw new HttpError(message, res.status, data);
  }

  return data;
}

export async function httpDownload(path, { token } = {}) {
  const res = await authedFetch(path, {}, token);

  if (!res.ok) {
    const data = await parseJsonSafe(res);
    const message = (data && typeof data === "object" && data.message) || `Download failed (${res.status})`;
    throw new HttpError(message, res.status, data);
  }
  return res.blob();
}
