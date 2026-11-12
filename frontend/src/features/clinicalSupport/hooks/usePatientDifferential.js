import { useCallback, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getPatientDifferential } from "../services/clinicalSupportService";

export function usePatientDifferential() {
  const { token } = useAuth();
  const [support, setSupport] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const reset = useCallback(() => {
    setSupport(null);
    setError(null);
  }, []);

  const generate = useCallback(async (patientId) => {
    if (!patientId) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await getPatientDifferential(token, patientId);
      setSupport(res?.support || null);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  }, [token]);

  return { support, isLoading, error, generate, reset };
}
