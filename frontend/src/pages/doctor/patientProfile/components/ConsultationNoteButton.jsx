import { useState } from "react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { downloadConsultationNote } from "../../../../features/clinicalData/services/clinicalDataService";
import { saveBlob } from "../../../../utils/downloadBlob";

export function ConsultationNoteButton({ patientId }) {
  const { token } = useAuth();
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState(null);

  const download = async () => {
    setIsBusy(true);
    setError(null);
    try {
      saveBlob(await downloadConsultationNote(token, patientId), `consultation-note-${patientId}.pdf`);
    } catch (e) {
      setError(e?.message || "Could not create the consultation note");
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-5 py-3">
      <p className="text-xs text-slate-500">
        One printable note built from the latest diagnosis, examination and prescription.
      </p>
      <button
        type="button"
        onClick={download}
        disabled={isBusy}
        className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isBusy ? "Preparing…" : "Download consultation note (PDF)"}
      </button>
      {error ? (
        <p role="alert" className="w-full text-xs font-semibold text-red-700">
          {error}
        </p>
      ) : null}
    </div>
  );
}
