import { useCallback, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { HttpError } from "../../../services/httpClient";
import { runSafetyCheck } from "../services/medicationSafetyService";

export function useSafetyCheck() {
  const { token } = useAuth();
  const [result, setResult] = useState(null);
  const [resultKey, setResultKey] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const latestRequest = useRef(0);

  // The previous result stays visible while a new check runs, and a slow earlier
  // response can never overwrite a newer one.
  const check = useCallback(
    async (payload) => {
      const requestId = ++latestRequest.current;
      setIsLoading(true);
      setError(null);
      try {
        const res = await runSafetyCheck(token, payload);
        if (requestId === latestRequest.current) {
          setResult(res?.result || null);
          setResultKey(JSON.stringify(payload));
        }
      } catch (e) {
        if (requestId !== latestRequest.current) return;
        setError(
          e instanceof HttpError && e.status === 404
            ? new Error(e.data?.message || "Safety check is not available for this patient.")
            : e,
        );
      } finally {
        if (requestId === latestRequest.current) setIsLoading(false);
      }
    },
    [token],
  );

  const reset = useCallback(() => {
    latestRequest.current += 1;
    setResult(null);
    setResultKey(null);
    setError(null);
    setIsLoading(false);
  }, []);

  // resultKey identifies the request the current result answers, so callers can tell when it is out of date.
  return { result, resultKey, isLoading, error, check, reset };
}
