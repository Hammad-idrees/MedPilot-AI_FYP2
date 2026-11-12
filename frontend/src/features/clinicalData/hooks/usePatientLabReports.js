import { useEffect, useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { fetchLabReports } from "../services/clinicalDataService";

// The patient's lab reports, newest first. Cleared as soon as the patient changes so another
// patient's reports are never shown or attached.
export function usePatientLabReports(patientId) {
  const { token } = useAuth();
  const [state, setState] = useState({ forPatient: null, reports: [], isLoading: false, error: null });

  useEffect(() => {
    if (!patientId || !token) return undefined;
    let cancelled = false;
    // until this request answers, the check below reports the new patient as loading
    fetchLabReports(token, patientId)
      .then((res) => !cancelled && setState({ forPatient: patientId, reports: res?.reports || [], isLoading: false, error: null }))
      .catch((e) => !cancelled && setState({ forPatient: patientId, reports: [], isLoading: false, error: e?.message || "Could not load lab reports" }));
    return () => {
      cancelled = true;
    };
  }, [patientId, token]);

  if (!patientId || state.forPatient !== patientId) return { reports: [], isLoading: Boolean(patientId), error: null };
  return state;
}
