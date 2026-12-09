import { useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { VoiceView } from "./VoiceViews";

const LABEL = { idle: "Talk to MedPilot", connecting: "Connecting…", listening: "Listening", thinking: "Thinking…", speaking: "Speaking" };

export function VoiceWidget({ agent, token, patient, view, onView, onClearPatient, onOpenPatient, onUseInterview }) {
  const { status, error, caption, start, stop, send, canListen, language, setLanguage, languages } = agent;
  const [typed, setTyped] = useState("");
  const active = status !== "idle";
  const cardPatient = view?.patient;

  // a new result is a new card, so edits and errors from the previous one are not carried over
  const [card, setCard] = useState({ view, key: 0 });
  if (card.view !== view) setCard({ view, key: card.key + 1 });

  return (
    <div className="fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
      {view && (
        <section aria-label="Voice result" className="max-h-[50vh] w-96 max-w-full overflow-y-auto sm:max-h-[60vh] rounded-2xl border border-slate-200 bg-white p-4 shadow-xl">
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
          <VoiceView key={card.key} view={view} token={token} onView={onView} onOpenPatient={onOpenPatient} onUseInterview={onUseInterview} agent={agent} />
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
      {active && send && (
        <form
          className="flex w-96 max-w-full items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2 shadow"
          onSubmit={(e) => {
            e.preventDefault();
            send(typed);
            setTyped("");
          }}
        >
          <input
            aria-label="Type a request"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder={canListen ? "Or type a request…" : "Type a request…"}
            className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-sm text-slate-900"
          />
          <select aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-lg border border-slate-300 px-1 py-1.5 text-xs text-slate-700">
            {Object.entries(languages).map(([key, l]) => (
              <option key={key} value={key}>
                {l.label}
              </option>
            ))}
          </select>
          <button type="submit" disabled={!typed.trim()} className="rounded-lg bg-blue-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50">
            Send
          </button>
        </form>
      )}
      {active && send && !canListen && <p className="w-96 max-w-full rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow">This browser cannot hear you. Type your request, or use Chrome to speak.</p>}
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
