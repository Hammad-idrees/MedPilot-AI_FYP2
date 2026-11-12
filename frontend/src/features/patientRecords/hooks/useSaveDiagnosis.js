import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { saveDiagnosis } from "../services/patientRecordService";

export function useSaveDiagnosis() {
  const { token } = useAuth();
  const [saving, setSaving]   = useState(false);
  const [saved,  setSaved]    = useState(false);
  const [reportId, setReportId] = useState(null);
  const [error,  setError]    = useState(null);

  const save = async (payload) => {
    setSaving(true);
    setError(null);
    try {
      const res = await saveDiagnosis(token, payload);
      setReportId(res?.report?.id ?? null);
      setSaved(true);
    } catch (e) {
      setError(e?.message || "Failed to save diagnosis");
    } finally {
      setSaving(false);
    }
  };

  const reset = () => { setSaved(false); setReportId(null); setError(null); };

  return { save, saving, saved, reportId, error, reset };
}
