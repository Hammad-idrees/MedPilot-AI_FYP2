import { useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getReceptionistStats } from "../services/receptionistStatsService";

export function useReceptionistStats() {
  const { token } = useAuth();
  const [stats, setStats] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const refresh = async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await getReceptionistStats(token);
      setStats(res?.stats || null);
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

  return { stats, isLoading, error, refresh };
}

