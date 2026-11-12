import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import * as api from "../services/alertsService";
import { ALERTS_CHANGED_EVENT } from "./useUnreadAlertCount";

/**
 * Alerts (open) and follow-ups (open) for the signed-in doctor, with the actions on them. Every action
 * reloads both lists, because acknowledging an alert or completing a follow-up can change either.
 */
export function useAlertsAndFollowUps() {
  const { token } = useAuth();
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);
  const signedIn = Boolean(token);

  const [state, setState] = useState({ alerts: [], truncated: false, followUps: [], loaded: false, error: null });
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState(null);

  const load = useCallback(async () => {
    try {
      const [alerts, followUps] = await Promise.all([
        api.listAlerts(tokenRef.current),
        api.listFollowUps(tokenRef.current),
      ]);
      setState({ alerts: alerts.alerts, truncated: Boolean(alerts.truncated), followUps: followUps.followUps, loaded: true, error: null });
    } catch (error) {
      setState((s) => ({ ...s, loaded: true, error }));
    }
  }, []);

  useEffect(() => {
    if (!signedIn) return undefined;
    let ignore = false;
    Promise.resolve().then(() => {
      if (!ignore) load();
    });
    return () => {
      ignore = true;
    };
  }, [signedIn, load]);

  const run = useCallback(
    async (action) => {
      setBusy(true);
      setActionError(null);
      try {
        const result = await action(tokenRef.current);
        await load();
        window.dispatchEvent(new Event(ALERTS_CHANGED_EVENT));
        return result;
      } catch (error) {
        setActionError(error);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [load],
  );

  return {
    ...state,
    busy,
    actionError,
    reload: load,
    acknowledge: (id) => run((t) => api.acknowledgeAlert(t, id)),
    resolve: (id) => run((t) => api.resolveAlert(t, id)),
    createFollowUp: (payload) => run((t) => api.createFollowUp(t, payload)),
    completeFollowUp: (id) => run((t) => api.completeFollowUp(t, id)),
    cancelFollowUp: (id) => run((t) => api.cancelFollowUp(t, id)),
  };
}
