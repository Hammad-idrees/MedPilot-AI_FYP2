import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { saveXray } from "../services/patientRecordService";

export function useSaveXrayReport() {
  const { token } = useAuth();
  const [saving,  setSaving]  = useState(false);
  const [saved,   setSaved]   = useState(false);
  const [error,   setError]   = useState(null);

  const save = async (payload) => {
    setSaving(true);
    setSaved(false);
    setError(null);
    try {
      await saveXray(token, payload);
      setSaved(true);
    } catch (e) {
      setError(e?.message || "Failed to save X-ray report");
    } finally {
      setSaving(false);
    }
  };

  return { save, saving, saved, error };
}
