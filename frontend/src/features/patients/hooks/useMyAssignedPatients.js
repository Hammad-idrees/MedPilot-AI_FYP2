import { useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { listMyAssignedPatients } from "../services/doctorPatientsService";

export function useMyAssignedPatients() {
  const { token } = useAuth();
  const [patients, setPatients] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await listMyAssignedPatients(token);
      setPatients(res?.patients || []);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (token) refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token]);

  return { patients, isLoading, error, refresh };
}

