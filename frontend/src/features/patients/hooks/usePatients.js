import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { listPatients } from "../services/patientsQueryService";

export function usePatients() {
  const { token } = useAuth();
  const [patients, setPatients] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await listPatients(token);
      setPatients(res?.patients || []);
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    async function run() {
      setIsLoading(true);
      setError(null);
      try {
        const res = await listPatients(token);
        if (!active) return;
        setPatients(res?.patients || []);
      } catch (e) {
        if (!active) return;
        setError(e);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    if (token) run();
    return () => {
      active = false;
    };
  }, [token]);

  const byId = useMemo(() => {
    const map = new Map();
    for (const p of patients) map.set(String(p.id), p);
    return map;
  }, [patients]);

  return { patients, byId, isLoading, error, refresh };
}

