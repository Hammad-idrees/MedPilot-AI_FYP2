import { useEffect, useMemo, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { listDoctors } from "../services/usersService";

export function useDoctors() {
  const { token } = useAuth();
  const [doctors, setDoctors] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    async function run() {
      setIsLoading(true);
      setError(null);
      try {
        const res = await listDoctors(token);
        if (!active) return;
        setDoctors(res?.doctors || []);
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
    for (const d of doctors) map.set(String(d.id), d);
    return map;
  }, [doctors]);

  return { doctors, byId, isLoading, error };
}

