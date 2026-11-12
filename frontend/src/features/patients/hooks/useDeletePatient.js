import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { deletePatient } from "../services/patientsService";

export function useDeletePatient() {
  const { token } = useAuth();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [success, setSuccess] = useState(null);

  const remove = async (patientId) => {
    setIsLoading(true);
    setError(null);
    setSuccess(null);
    try {
      const res = await deletePatient(token, patientId);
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
    remove,
    isLoading,
    error,
    success,
    clearStatus: () => {
      setError(null);
      setSuccess(null);
    },
  };
}

