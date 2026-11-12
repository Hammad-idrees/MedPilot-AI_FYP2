const TOKEN_KEY = "medpilot.token";
const REFRESH_KEY = "medpilot.refreshToken";
const USER_KEY = "medpilot.user";

// Fired by the HTTP client after it silently renews the access token, and when the session can no
// longer be renewed, so AuthContext can update its state.
export const TOKENS_UPDATED_EVENT = "medpilot:tokens-updated";
export const SESSION_EXPIRED_EVENT = "medpilot:session-expired";

function safeParse(json) {
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function setOrRemove(key, value) {
  if (!value) localStorage.removeItem(key);
  else localStorage.setItem(key, value);
}

export const authStorage = {
  getToken() {
    return localStorage.getItem(TOKEN_KEY);
  },
  setToken(token) {
    setOrRemove(TOKEN_KEY, token);
  },
  getRefreshToken() {
    return localStorage.getItem(REFRESH_KEY);
  },
  setRefreshToken(refreshToken) {
    setOrRemove(REFRESH_KEY, refreshToken);
  },
  getUser() {
    const raw = localStorage.getItem(USER_KEY);
    if (!raw) return null;
    return safeParse(raw);
  },
  setUser(user) {
    if (!user) localStorage.removeItem(USER_KEY);
    else localStorage.setItem(USER_KEY, JSON.stringify(user));
  },
  clear() {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(REFRESH_KEY);
    localStorage.removeItem(USER_KEY);
  },
};
