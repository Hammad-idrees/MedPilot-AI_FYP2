import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import {
  activateRecalibration,
  fetchDashboard,
  fetchPerformance,
  fetchRecalibration,
  fetchRiskSettings,
  fetchSettingsHistory,
  proposeRecalibration,
  retireRecalibration,
  saveRiskSettings,
} from "../services/predictiveService";

// Loads one thing for the signed-in user, once `enabled`, and reloads on request.
function useLoad(load, enabled = true) {
  const { token } = useAuth();
  const [state, setState] = useState({ data: null, error: null, loaded: false });
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!token || !enabled) return undefined;
    let cancelled = false;
    load(token)
      .then((data) => !cancelled && setState({ data, error: null, loaded: true }))
      .catch((e) => !cancelled && setState({ data: null, error: e?.message || "Request failed", loaded: true }));
    return () => {
      cancelled = true;
    };
  }, [token, enabled, load, reloads]);

  const refresh = useCallback(() => setReloads((n) => n + 1), []);
  return { data: state.data, error: state.error, isLoading: Boolean(enabled) && !state.loaded, refresh };
}

/** Clinic overview: a doctor's own patients, or the whole clinic (small groups hidden) for an administrator. */
export const useClinicDashboard = (enabled = true) => useLoad(fetchDashboard, enabled);

/** Shadow-mode performance of the models. Loads only once `enabled`, because it reads outcome data. */
export const usePerformance = (enabled = true) => useLoad(fetchPerformance, enabled);

/** Clinic settings with the bounds, the change history and a way to save. The server's message is kept when a save is refused. */
export function useRiskSettings() {
  const { token } = useAuth();
  const settings = useLoad(fetchRiskSettings);
  const history = useLoad(fetchSettingsHistory);
  const [save, setSave] = useState({ isSaving: false, error: null, errors: [], savedVersion: null });

  const saveSettings = useCallback(
    async (change) => {
      setSave({ isSaving: true, error: null, errors: [], savedVersion: null });
      try {
        const saved = await saveRiskSettings(token, change);
        setSave({ isSaving: false, error: null, errors: [], savedVersion: saved.version });
        settings.refresh();
        history.refresh();
        return true;
      } catch (e) {
        setSave({ isSaving: false, error: e?.message || "The settings could not be saved", errors: e?.data?.errors ?? [], savedVersion: null });
        return false;
      }
    },
    [token, settings, history],
  );

  return { settings, history, save: saveSettings, ...save };
}

/** Per-condition recalibration status with propose, activate and retire. Each action reloads the status. */
export function useRecalibration() {
  const { token } = useAuth();
  const status = useLoad(fetchRecalibration);
  const [action, setAction] = useState({ busy: null, error: null, notice: null });

  const run = useCallback(
    async (key, work, notice) => {
      setAction({ busy: key, error: null, notice: null });
      try {
        const result = await work();
        setAction({ busy: null, error: null, notice: typeof notice === "function" ? notice(result) : notice });
        status.refresh();
        return result;
      } catch (e) {
        setAction({ busy: null, error: e?.message || "The action failed", notice: null });
        return null;
      }
    },
    [status],
  );

  const propose = useCallback(
    (condition) => run(`propose:${condition}`, () => proposeRecalibration(token, condition), (r) => (r.proposed ? "A proposal was saved. It is not active until you activate it." : r.reason)),
    [run, token],
  );
  const activate = useCallback((id) => run(`activate:${id}`, () => activateRecalibration(token, id), "Activated. The next assessment shows adjusted scores."), [run, token]);
  const retire = useCallback((id, notes) => run(`retire:${id}`, () => retireRecalibration(token, id, notes), "Retired. Scores are back to the model's own values."), [run, token]);

  return { status, ...action, propose, activate, retire };
}
