import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { fetchPatientRecords } from "../services/patientRecordService";

export function usePatientRecords(patientId) {
  const { token } = useAuth();
  const [data,      setData]      = useState(null);   // { patient, diagnoses, prescriptions }
  const [isLoading, setIsLoading] = useState(false);
  const [error,     setError]     = useState(null);

  const load = useCallback(async () => {
    if (!patientId || !token) return;
    setIsLoading(true);
    setError(null);
    try {
      const res = await fetchPatientRecords(token, patientId);
      setData(res);
    } catch (e) {
      setError(e?.message || "Failed to load patient records");
    } finally {
      setIsLoading(false);
    }
  }, [patientId, token]);

  useEffect(() => { load(); }, [load]);

  return { data, isLoading, error, refresh: load };
}
