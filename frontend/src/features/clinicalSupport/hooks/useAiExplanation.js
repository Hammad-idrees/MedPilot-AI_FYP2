import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getAiExplanationStatus, requestAiExplanation } from "../services/clinicalSupportService";

/** The optional AI explanation: nothing is sent until `run` is called. */
export function useAiExplanation() {
  const { token } = useAuth();
  const [explanation, setExplanation] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const run = async (payload) => {
    setIsLoading(true);
    setError(null);
    setExplanation(null);
    try {
      const res = await requestAiExplanation(token, payload);
      setExplanation(res?.explanation || null);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  const reset = useCallback(() => {
    setExplanation(null);
    setError(null);
  }, []);

  return { explanation, isLoading, error, run, reset };
}

/** Whether the AI explanation can run (an AI key is set and the AI service answers). Checked once. */
export function useAiExplanationStatus() {
  const { token } = useAuth();
  const [status, setStatus] = useState({ checked: false, available: false, detail: null });

  useEffect(() => {
    let cancelled = false;
    getAiExplanationStatus(token)
      .then((res) => !cancelled && setStatus({ checked: true, available: Boolean(res?.available), detail: res?.detail || null }))
      .catch(() => !cancelled && setStatus({ checked: true, available: false, detail: "Could not check the AI service." }));
    return () => {
      cancelled = true;
    };
  }, [token]);

  return status;
}
