import { useState } from "react";
import { useAuth } from "../../auth/context/AuthContext";
import { savePrescription } from "../services/patientRecordService";

export function useSavePrescription() {
  const { token } = useAuth();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [recordId, setRecordId] = useState(null);
  const [error, setError] = useState(null);
  // drugs the server found could not be fully checked and wants acknowledged (the earlier check may not have shown them)
  const [serverUnchecked, setServerUnchecked] = useState(null);

  const save = async (payload) => {
    setSaving(true);
    setError(null);
    try {
      const res = await savePrescription(token, payload);
      setRecordId(res?.record?.id ?? null);
      setSaved(true);
    } catch (e) {
      // The server refuses unacknowledged critical flags and says which ones.
      const flags = e?.data?.code === "UNACKNOWLEDGED_CRITICAL" ? e.data.flags : [];
      const detail = flags.map((f) => f.message).join(" · ");
      if (e?.data?.code === "UNACKNOWLEDGED_UNCHECKED") {
        setServerUnchecked(e.data.unchecked ?? null);
        setError("Some drugs could not be fully checked. Tick the box above to confirm you have checked them in another reference, then save again.");
        return;
      }
      setError(detail ? `${e.message}: ${detail}` : e?.message || "Failed to save prescription");
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setSaved(false);
    setRecordId(null);
    setError(null);
  };

  return { save, saving, saved, recordId, error, serverUnchecked, reset };
}
