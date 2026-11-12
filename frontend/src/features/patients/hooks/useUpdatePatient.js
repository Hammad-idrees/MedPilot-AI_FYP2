import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { fetchPatientById, updatePatient } from "../services/patientsService";
import { mapFieldErrors } from "../utils/errors";

export function useUpdatePatient() {
  const { token } = useAuth();
  const [isLoading, setIsLoading]   = useState(false);
  const [isFetching, setIsFetching] = useState(false);
  const [error, setError]           = useState(null);
  const [success, setSuccess]       = useState(null);

  const load = async (patientId) => {
    setIsFetching(true);
    setError(null);
    try {
      const res = await fetchPatientById(token, patientId);
      return res?.patient ?? null;
    } catch (e) {
      setError(e);
      return null;
    } finally {
      setIsFetching(false);
    }
  };

  const submit = async (patientId, payload) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await updatePatient(token, patientId, payload);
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
    load,
    submit,
    isFetching,
    isLoading,
    error,
    fieldErrors: mapFieldErrors(error),
    success,
    clearStatus: () => { setError(null); setSuccess(null); },
  };
}
