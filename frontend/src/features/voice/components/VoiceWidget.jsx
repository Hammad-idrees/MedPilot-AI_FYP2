import { useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { VoiceView } from "./VoiceViews";

const LABEL = { idle: "Talk to MedPilot", connecting: "Connecting…", listening: "Listening", speaking: "Speaking" };

export function VoiceWidget({ agent, token, patient, view, onView, onClearPatient, onOpenPatient }) {
  const { status, error, caption, start, stop } = agent;
  const active = status !== "idle";
  const cardPatient = view?.patient;

  // a new result is a new card, so edits and errors from the previous one are not carried over
  const [card, setCard] = useState({ view, key: 0 });
  if (card.view !== view) setCard({ view, key: card.key + 1 });

  return (
    <div className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
      {view && (
        <section aria-label="Voice result" className="max-h-[60vh] w-96 max-w-full overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900">{view.title}</h2>
              {cardPatient && (
                <p className="text-xs font-semibold text-blue-700">
                  {cardPatient.name} · #{cardPatient.id}
                </p>
              )}
            </div>
            <button type="button" aria-label="Close voice result" onClick={() => onView(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
              <X size={16} />
            </button>
          </div>
          <VoiceView key={card.key} view={view} token={token} onView={onView} onOpenPatient={onOpenPatient} agent={agent} />
        </section>
      )}

      {error && (
        <p role="alert" className="w-72 max-w-full rounded-xl border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 shadow">
          {error}
        </p>
      )}
      {active && caption.text && (
        <p className="w-72 max-w-full rounded-xl bg-slate-900/90 px-3 py-2 text-xs text-white shadow">
          <strong>{caption.who === "you" ? "You: " : "MedPilot: "}</strong>
          {caption.text.slice(-200)}
        </p>
      )}
      {patient && (
        <p className="flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50 py-1 pl-3 pr-1 text-xs font-semibold text-blue-900 shadow">
          Voice patient: {patient.name} #{patient.id}
          <button type="button" aria-label="Clear voice patient" onClick={onClearPatient} className="rounded-full p-1 hover:bg-blue-100">
            <X size={12} />
          </button>
        </p>
      )}
      <button
        type="button"
        onClick={active ? stop : start}
        aria-pressed={active}
        className={`flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-white shadow-lg ${active ? "bg-red-600 hover:bg-red-700" : "bg-blue-600 hover:bg-blue-700"}`}
      >
        {active ? <Square size={16} /> : <Mic size={16} />}
        <span>{LABEL[status]}</span>
      </button>
    </div>
  );
}
