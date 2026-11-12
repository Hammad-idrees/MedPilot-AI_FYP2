import { useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getUnreadCount } from "../services/alertsService";

export const ALERT_POLL_INTERVAL_MS = 30_000;
// fired by the alerts page after the doctor acts, so the bell updates at once instead of at the next poll
export const ALERTS_CHANGED_EVENT = "medpilot:alerts-changed";

/**
 * Number of unacknowledged alerts, refreshed every 30 seconds while the tab is visible and again when
 * it becomes visible. A failed poll keeps the last known count: a flaky network should not hide alerts.
 */
export function useUnreadAlertCount() {
  const { token } = useAuth();
  const [count, setCount] = useState(0);
  // the token is renewed in the background; reading it through a ref keeps the timer running
  const tokenRef = useRef(token);
  useEffect(() => {
    tokenRef.current = token;
  }, [token]);
  const signedIn = Boolean(token);

  useEffect(() => {
    if (!signedIn) return undefined;
    let stopped = false;

    const poll = () => {
      if (document.hidden) return;
      getUnreadCount(tokenRef.current)
        .then((res) => {
          if (!stopped && Number.isInteger(res?.unreadCount)) setCount(res.unreadCount);
        })
        .catch(() => {});
    };

    poll();
    const timer = setInterval(poll, ALERT_POLL_INTERVAL_MS);
    document.addEventListener("visibilitychange", poll);
    window.addEventListener(ALERTS_CHANGED_EVENT, poll);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", poll);
      window.removeEventListener(ALERTS_CHANGED_EVENT, poll);
    };
  }, [signedIn]);

  return count;
}
