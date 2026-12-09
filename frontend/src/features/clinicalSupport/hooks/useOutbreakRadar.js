import { useCallback, useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { getOutbreakCities, getOutbreakHistory, getOutbreakRadar, refreshOutbreakRadar } from "../services/clinicalSupportService";

/** The radar's cities and the clinic's default city (loaded once). */
export function useOutbreakCities() {
  const { token } = useAuth();
  const [state, setState] = useState({ cities: [], defaultCity: "", enabled: false, loaded: false });

  useEffect(() => {
    let cancelled = false;
    getOutbreakCities(token)
      .then((res) => !cancelled && setState({ cities: res?.cities || [], defaultCity: res?.defaultCity || "", enabled: Boolean(res?.enabled), loaded: true }))
      .catch(() => !cancelled && setState((s) => ({ ...s, loaded: true })));
    return () => {
      cancelled = true;
    };
  }, [token]);

  return state;
}

/** The disease radar for one city; `refresh` (a doctor's "Refresh now") gathers every source now. */
export function useOutbreakRadar(city) {
  const { token } = useAuth();
  const [radar, setRadar] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    if (!city) return;
    setIsLoading(true);
    setError(null);
    try {
      setRadar(await getOutbreakRadar(token, city));
    } catch (e) {
      setError(e);
    } finally {
      setIsLoading(false);
    }
  }, [token, city]);

  useEffect(() => {
    load();
  }, [load]);

  // refresh({ claude: false }) refreshes the free sources only; refresh() also asks for the Claude search (paid, 12 h limit)
  const refresh = async ({ claude = true } = {}) => {
    setRefreshing(claude ? "claude" : "free");
    setError(null);
    try {
      setRadar(await refreshOutbreakRadar(token, city, { claude }));
    } catch (e) {
      setError(e);
    } finally {
      setRefreshing(false);
    }
  };

  return { radar, isLoading, refreshing, error, reload: load, refresh };
}

/** The city's radar day by day, for the trend chart; reloads when `version` changes (e.g. after a refresh). */
export function useOutbreakHistory(city, version) {
  const { token } = useAuth();
  const [history, setHistory] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!city) return undefined;
    let cancelled = false;
    getOutbreakHistory(token, city)
      .then((h) => !cancelled && (setHistory(h), setError(null)))
      .catch((e) => !cancelled && setError(e));
    return () => {
      cancelled = true;
    };
  }, [token, city, version]);

  return { history, error };
}
