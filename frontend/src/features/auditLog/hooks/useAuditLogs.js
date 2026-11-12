import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { listAuditLogs } from "../services/auditLogService";

export function useAuditLogs(filters) {
  const { token } = useAuth();
  // filters is a plain object; its JSON is the dependency so a new literal does not refetch
  const key = JSON.stringify(filters);
  const [reloadCount, setReloadCount] = useState(0);
  const requestId = `${key}|${reloadCount}`;
  // last settled request: its data stays on screen while the next one loads
  const [settled, setSettled] = useState({ id: null, data: null, error: null });

  // the token is renewed in the background; reading it through a ref avoids refetching on every renewal
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);
  const signedIn = Boolean(token);

  useEffect(() => {
    if (!signedIn) return undefined;
    let ignore = false; // a slower, older response must not overwrite a newer one
    listAuditLogs(tokenRef.current, JSON.parse(key))
      .then((data) => {
        if (!ignore) setSettled({ id: requestId, data, error: null });
      })
      .catch((error) => {
        if (!ignore) setSettled((s) => ({ id: requestId, data: s.data, error }));
      });
    return () => {
      ignore = true;
    };
  }, [signedIn, key, requestId, reloadCount]);

  return {
    data: settled.data,
    isLoading: signedIn && settled.id !== requestId,
    error: settled.id === requestId ? settled.error : null,
    reload: () => setReloadCount((n) => n + 1),
  };
}
