import { httpRequest } from "../../../services/httpClient";

export async function login({ email, password }) {
  return await httpRequest("/auth/login", {
    method: "POST",
    body: { email, password },
  });
}

// Ends the server-side session. Sent without an access token on purpose: it may already have expired.
export async function logout(refreshToken) {
  return await httpRequest("/auth/logout", {
    method: "POST",
    body: { refreshToken },
  });
}
