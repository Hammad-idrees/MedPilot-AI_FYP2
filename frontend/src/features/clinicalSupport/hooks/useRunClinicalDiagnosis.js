import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { runClinicalDiagnosis } from "../services/clinicalSupportService";

export function useRunClinicalDiagnosis() {
  const { token } = useAuth();
  const [support, setSupport] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const runDiagnosis = async (payload) => {
    setIsLoading(true);
    setError(null);
    setSupport(null);
    try {
      const res = await runClinicalDiagnosis(token, payload);
      setSupport(res?.support || null);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  const reset = () => {
    setSupport(null);
    setError(null);
  };

  return { support, isLoading, error, runDiagnosis, reset };
}
