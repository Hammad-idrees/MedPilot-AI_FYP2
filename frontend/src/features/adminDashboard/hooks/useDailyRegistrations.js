import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getDailyRegistrations } from "../services/adminStatsService";

export function useDailyRegistrations() {
  const { token } = useAuth();
  const [data, setData]       = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState(null);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getDailyRegistrations(token);
      setData(res?.registrations ?? []);
    } catch (err) {
      setError(err?.message || "Failed to load registrations");
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => { load(); }, [load]);

  return { data, loading, error, reload: load };
}
