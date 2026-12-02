import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import {
  createCareGapFollowUp,
  fetchCareGaps,
  fetchCohort,
  fetchHistory,
  fetchInputs,
  fetchMedicationRisks,
  fetchModelCards,
  fetchNextTests,
  fetchPublishedScores,
  fetchRiskProfile,
  fetchTrajectories,
  fetchTriage,
  runAssessment,
  saveRiskProfile,
} from "../services/predictiveService";

// Loads something keyed by an id. Results are stored with the key they answer, so another patient's
// data is never shown under the current one, and a slow response for an old key is discarded.
export function useKeyedLoad(load, key) {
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

// Assigned patients ranked by the priority score. Loaded only once `enabled`, because it reads the whole cohort's history.
export function useCohortTriage(enabled) {
  const { token } = useAuth();
  const [state, setState] = useState({ data: null, error: null, loaded: false });
  const [reloads, setReloads] = useState(0);

  useEffect(() => {
    if (!token || !enabled) return undefined;
    let cancelled = false;
    fetchTriage(token)
      .then((data) => !cancelled && setState({ data, error: null, loaded: true }))
      .catch((e) => !cancelled && setState({ data: null, error: e?.message || "Could not load the priority list", loaded: true }));
    return () => {
      cancelled = true;
    };
  }, [token, enabled, reloads]);

  return { data: state.data, error: state.error, isLoading: Boolean(enabled) && !state.loaded, refresh: useCallback(() => setReloads((n) => n + 1), []) };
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

// Published scores for the data-input step. `refresh` re-reads them, for example after the risk profile is saved.
export const usePublishedScores = (patientId) => useKeyedLoad(fetchPublishedScores, patientId);

export const usePatientTrajectories = (patientId) => useKeyedLoad(fetchTrajectories, patientId);

// "What would sharpen this?" calls the model service several times, so nothing is requested until `enabled`.
export const useNextTests = (patientId, enabled) => useKeyedLoad(fetchNextTests, enabled ? patientId : null);

export const useMedicationRisks = (patientId) => useKeyedLoad(fetchMedicationRisks, patientId);

// The patient's care gaps and a way to add a follow-up for one. Progress and errors are kept per care gap rule and
// only shown for the patient they were made for.
export function useCareGaps(patientId) {
  const { token } = useAuth();
  const { refresh, ...loaded } = useKeyedLoad(fetchCareGaps, patientId);
  const [action, setAction] = useState({ key: null, ruleId: null, error: null });

  const addFollowUp = useCallback(
    async (ruleId) => {
      setAction({ key: patientId, ruleId, error: null });
      try {
        await createCareGapFollowUp(token, patientId, ruleId);
        setAction({ key: patientId, ruleId: null, error: null });
        refresh();
        return true;
      } catch (e) {
        setAction({ key: patientId, ruleId: null, error: { ruleId, message: e?.message || "The follow-up could not be saved" } });
        return false;
      }
    },
    [token, patientId, refresh],
  );

  const current = action.key === patientId;
  return { ...loaded, refresh, addFollowUp, pendingRuleId: current ? action.ruleId : null, actionError: current ? action.error : null };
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
