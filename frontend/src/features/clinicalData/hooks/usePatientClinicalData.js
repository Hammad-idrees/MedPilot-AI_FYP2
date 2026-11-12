import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { fetchOverview, fetchReferenceRanges, fetchLabTrend } from "../services/clinicalDataService";

export function usePatientClinicalData(patientId) {
  const { token } = useAuth();
  const [data, setData] = useState(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);

  const latestRequest = useRef(0);

  const load = useCallback(async () => {
    if (!patientId || !token) return;
    const requestId = ++latestRequest.current;
    setIsLoading(true);
    setError(null);
    try {
      const overview = await fetchOverview(token, patientId);
      if (requestId === latestRequest.current) setData(overview);
    } catch (e) {
      if (requestId === latestRequest.current) setError(e?.message || "Failed to load clinical data");
    } finally {
      if (requestId === latestRequest.current) setIsLoading(false);
    }
  }, [patientId, token]);

  // Drop the previous patient's data immediately so it is never shown under the new patient.
  useEffect(() => {
    setData(null);
    load();
  }, [load]);

  return { data, isLoading, error, refresh: load };
}

export function useReferenceRanges() {
  const { token } = useAuth();
  const [tests, setTests] = useState([]);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    fetchReferenceRanges(token)
      .then(({ ranges }) => {
        const byCode = new Map();
        ranges.forEach((r) => byCode.has(r.testCode) || byCode.set(r.testCode, r));
        if (!cancelled) setTests([...byCode.values()]);
      })
      .catch(() => {
        if (!cancelled) setTests([]);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  return tests;
}

export function useLabTrend(patientId, testCode) {
  const { token } = useAuth();
  const [trend, setTrend] = useState(null);

  useEffect(() => {
    if (!patientId || !testCode || !token) return undefined;
    let cancelled = false;
    fetchLabTrend(token, patientId, testCode)
      .then((res) => !cancelled && setTrend(res))
      .catch(() => !cancelled && setTrend(null));
    return () => {
      cancelled = true;
    };
  }, [token, patientId, testCode]);

  return patientId && testCode ? trend : null;
}
