import { useCallback, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { requestEvidenceReview } from "../services/clinicalSupportService";

/** The Diagnosis 2.0 evidence review: nothing is sent until `run` is called. */
export function useEvidenceReview() {
  const { token } = useAuth();
  const [review, setReview] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const run = async (payload) => {
    setIsLoading(true);
    setError(null);
    setReview(null);
    try {
      const res = await requestEvidenceReview(token, payload);
      setReview(res?.review || null);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  const reset = useCallback(() => {
    setReview(null);
    setError(null);
  }, []);

  return { review, isLoading, error, run, reset };
}
