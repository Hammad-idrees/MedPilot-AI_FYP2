import { useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getDiagnosisModelCard } from "../services/clinicalSupportService";

/** The statistical model's card (data, method, evaluation). Loaded the first time `enabled` (the card is open). */
export function useDiagnosisModelCard(enabled) {
  const { token } = useAuth();
  const [state, setState] = useState({ card: null, error: null });

  useEffect(() => {
    if (!enabled || state.card || state.error) return undefined;
    let cancelled = false;
    getDiagnosisModelCard(token)
      .then((res) => !cancelled && setState({ card: res?.card || null, error: null }))
      .catch((e) => !cancelled && setState({ card: null, error: e }));
    return () => {
      cancelled = true;
    };
  }, [enabled, token, state.card, state.error]);

  // loading is derived: open, and neither an answer nor an error yet
  return { ...state, isLoading: Boolean(enabled && !state.card && !state.error) };
}
