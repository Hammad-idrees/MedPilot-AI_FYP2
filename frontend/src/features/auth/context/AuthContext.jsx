import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { authStorage, SESSION_EXPIRED_EVENT, TOKENS_UPDATED_EVENT } from "../utils/authStorage";
import { logout as logoutApi } from "../services/authService";

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => authStorage.getToken());
  const [user, setUser] = useState(() => authStorage.getUser());

  useEffect(() => {
    authStorage.setToken(token);
  }, [token]);

  useEffect(() => {
    authStorage.setUser(user);
  }, [user]);

  // The HTTP client renews the access token in the background, or reports that it cannot.
  useEffect(() => {
    const onRenewed = () => setToken(authStorage.getToken());
    const onExpired = () => {
      authStorage.clear();
      setToken(null);
      setUser(null);
    };
    // another tab renewed or ended the session: follow it
    const onStorage = (e) => {
      if (e.key === null || e.key === "medpilot.token") setToken(authStorage.getToken());
      if (e.key === null || e.key === "medpilot.user") setUser(authStorage.getUser());
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(TOKENS_UPDATED_EVENT, onRenewed);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(TOKENS_UPDATED_EVENT, onRenewed);
      window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
    };
  }, []);

  const value = useMemo(
    () => ({
      token,
      user,
      setToken,
      setUser,
      logout: () => {
        // revoke the session on the server (best effort), then forget everything locally
        const refreshToken = authStorage.getRefreshToken();
        if (refreshToken) logoutApi(refreshToken).catch(() => {});
        authStorage.clear();
        setToken(null);
        setUser(null);
      },
    }),
    [token, user],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
