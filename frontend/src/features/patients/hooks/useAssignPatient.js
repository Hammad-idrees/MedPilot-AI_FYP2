import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { assignPatient } from "../services/patientsService";
import { mapFieldErrors } from "../utils/errors";

export function useAssignPatient() {
  const { token } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const submit = async ({ patientId, doctorId }) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await assignPatient(token, patientId, doctorId);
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
    fieldErrors: mapFieldErrors(error),
    success,
    clearStatus: () => {
      setError(null);
      setSuccess(null);
    },
  };
}

