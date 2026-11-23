import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { fetchCohort, fetchHistory, fetchInputs, fetchModelCards, fetchRiskProfile, runAssessment, saveRiskProfile } from "../services/predictiveService";

// Loads something keyed by an id. Results are stored with the key they answer, so another patient's
// data is never shown under the current one, and a slow response for an old key is discarded.
function useKeyedLoad(load, key) {
  const { token } = useAuth();
  const [state, setState] = useState({ key: null, data: null, error: null });
  const [reloads, setReloads] = useState(0);
  const hasKey = key != null && key !== "";

  useEffect(() => {
    if (!token || !hasKey) return undefined;
    let cancelled = false;
    load(token, key)
      .then((data) => !cancelled && setState({ key, data, error: null }))
      .catch((e) => !cancelled && setState({ key, data: null, error: e?.message || "Request failed" }));
    return () => {
      cancelled = true;
    };
  }, [token, key, hasKey, load, reloads]);

  const current = state.key === key;
  return {
    data: current ? state.data : null,
    error: current ? state.error : null,
    isLoading: hasKey && !current,
    refresh: useCallback(() => setReloads((n) => n + 1), []),
  };
}

export function useRiskCohort() {
  const { token } = useAuth();
  const [state, setState] = useState({ patients: [], isLoading: true, error: null });
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    fetchCohort(token)
      .then((data) => !cancelled && setState({ patients: data.patients || [], isLoading: false, error: null }))
      .catch((e) => !cancelled && setState({ patients: [], isLoading: false, error: e?.message || "Could not load patients" }));
    return () => {
      cancelled = true;
    };
  }, [token, reloads]);

  return { ...state, refresh: useCallback(() => setReloads((n) => n + 1), []) };
}

export const usePatientRiskInputs = (patientId) => useKeyedLoad(fetchInputs, patientId);

export const useRiskHistory = (patientId) => useKeyedLoad(fetchHistory, patientId);

// The patient's structured risk profile and a way to save it. A save or its error is only shown for the patient
// it was made for, however the selection changed meanwhile.
export function useRiskProfile(patientId) {
  const { token } = useAuth();
  const { refresh, ...loaded } = useKeyedLoad(fetchRiskProfile, patientId);
  const [saveState, setSaveState] = useState({ key: null, isSaving: false, error: null });

  const save = useCallback(
    async (changes) => {
      setSaveState({ key: patientId, isSaving: true, error: null });
      try {
        await saveRiskProfile(token, patientId, changes);
        setSaveState({ key: patientId, isSaving: false, error: null });
        refresh();
        return true;
      } catch (e) {
        setSaveState({ key: patientId, isSaving: false, error: e?.message || "The risk profile could not be saved" });
        return false;
      }
    },
    [token, patientId, refresh],
  );

  const current = saveState.key === patientId;
  return { ...loaded, save, isSaving: current && saveState.isSaving, saveError: current ? saveState.error : null };
}

export function useModelCards() {
  const { token } = useAuth();
  const [cards, setCards] = useState(null);

  useEffect(() => {
    if (!token) return undefined;
    let cancelled = false;
    fetchModelCards(token)
      .then((res) => !cancelled && setCards(res))
      .catch(() => !cancelled && setCards({ available: false, cards: {} }));
    return () => {
      cancelled = true;
    };
  }, [token]);

  return cards;
}

export function useRiskAssessment() {
  const { token } = useAuth();
  const [result, setResult] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const assess = useCallback(
    async (patientId, overrides) => {
      setIsLoading(true);
      setError(null);
      try {
        const assessment = await runAssessment(token, patientId, overrides);
        setResult(assessment);
        return assessment;
      } catch (e) {
        setError(e?.message || "The assessment failed");
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [token],
  );

  const reset = useCallback(() => {
    setResult(null);
    setError(null);
  }, []);

  return { result, isLoading, error, assess, reset };
}
