import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { unassignPatient } from "../services/patientsService";

export function useUnassignPatient() {
  const { token } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError]         = useState(null);
  const [success, setSuccess]     = useState(null);

  const submit = async (patientId) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await unassignPatient(token, patientId);
      setSuccess(res);
      return res;
    } catch (e) {
      setError(e);
      throw e;
    } finally {
      setIsLoading(false);
    }
  };

  return {
    submit,
    isLoading,
    error,
    success,
    clearStatus: () => { setError(null); setSuccess(null); },
  };
}
