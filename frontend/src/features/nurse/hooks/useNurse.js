import { useCallback } from "react";
import { fetchLabReports, fetchVitals } from "../../clinicalData/services/clinicalDataService";
import { useKeyedLoad } from "../../predictive/hooks/usePredictive";
import { fetchNursePatients } from "../services/nurseService";

export function useNursePatients() {
  const { data, isLoading, error, refresh } = useKeyedLoad(fetchNursePatients, "mine");
  return { patients: data?.patients ?? [], isLoading, error, reload: refresh };
}

// The vitals and lab reports already recorded for one patient. Each answer is kept with the patient it was for, so the previous patient's
// rows are never shown under the next one.
export function useNurseRecords(patientId) {
  const vitals = useKeyedLoad(fetchVitals, patientId);
  const labs = useKeyedLoad(fetchLabReports, patientId);
  const { refresh: refreshVitals } = vitals;
  const { refresh: refreshLabs } = labs;
  const reload = useCallback(() => {
    refreshVitals();
    refreshLabs();
  }, [refreshVitals, refreshLabs]);

  return {
    vitals: vitals.data?.vitals ?? [],
    labReports: labs.data?.reports ?? [],
    isLoading: vitals.isLoading || labs.isLoading,
    error: vitals.error || labs.error,
    reload,
  };
}
