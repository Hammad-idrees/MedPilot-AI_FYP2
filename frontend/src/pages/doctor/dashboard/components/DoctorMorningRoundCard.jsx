import { useState } from "react";
import { PriorityList } from "../../../../features/voice/components/PriorityList";
import { useVoice } from "../../../../features/voice/context/voiceContext";

export function DoctorMorningRoundCard() {
  const { priority = [], loadPriority, openPatient } = useVoice();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  if (!loadPriority) return null;

  const load = async () => {
    setBusy(true);
    const result = await loadPriority();
    setMessage(result.error || result.message || null);
    setBusy(false);
  };

  return (
    <section className="rounded-2xl border border-slate-100 bg-white p-4 shadow-sm sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-extrabold text-slate-900">Morning round</h2>
          <p className="text-xs text-slate-500">Ask “Who needs me first today?” or load the list. It orders a worklist; it is not a diagnosis.</p>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
        >
          {busy ? "Loading…" : "Load priority list"}
        </button>
      </div>
      {message && <p className="mt-3 text-sm text-slate-600">{message}</p>}
      {priority.length > 0 && (
        <div className="mt-3">
          <PriorityList patients={priority} onOpen={openPatient} />
        </div>
      )}
    </section>
  );
}
