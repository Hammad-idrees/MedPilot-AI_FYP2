import { useState } from "react";
import { HeartPulse, Stethoscope, X } from "lucide-react";
import { VoiceOrb } from "./VoiceOrb";
import { VoiceView } from "./VoiceViews";

const LABEL = { idle: "Talk to MedPilot", connecting: "Connecting…", listening: "Listening", thinking: "Thinking…", speaking: "Speaking" };

export function VoiceWidget({ agent, token, patient, view, onView, onClearPatient, onOpenPatient, onUseInterview }) {
  const { status, error, caption, start, stop, send, canListen, language, setLanguage, languages } = agent;
  const [typed, setTyped] = useState("");
  const active = status !== "idle";
  const cardPatient = view?.patient;

  // where the doctor has dragged the assistant to; it stays inside the window
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = (dx, dy, box) => {
    const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
    setOffset((o) => ({
      x: o.x + clamp(dx, 8 - box.left, window.innerWidth - 8 - box.right),
      y: o.y + clamp(dy, 8 - box.top, window.innerHeight - 8 - box.bottom),
    }));
  };

  // a new result is a new card, so edits and errors from the previous one are not carried over
  const [card, setCard] = useState({ view, key: 0 });
  if (card.view !== view) setCard({ view, key: card.key + 1 });

  return (
    <div style={{ transform: `translate(${offset.x}px, ${offset.y}px)` }} data-drift={!active && !view && !error ? "on" : "off"} className="vscope fixed bottom-4 right-4 z-50 flex max-w-[calc(100vw-2rem)] flex-col items-end gap-2">
      {view && (
        <section aria-label="Voice result" className="max-h-[50vh] w-96 max-w-full overflow-y-auto sm:max-h-[60vh] vs-card p-4">
          <div className="vs-head flex items-start justify-between gap-3">
            <svg className="vs-ecg" viewBox="0 0 80 24" aria-hidden="true">
              <path d="M0 12 H20 L24 12 L28 3 L34 21 L38 12 H46 L49 9 L52 12 H80" />
            </svg>
            <div className="flex items-center gap-2.5">
              <span className="vs-badge" aria-hidden="true">
                <Stethoscope size={16} />
              </span>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900">{view.title}</h2>
                {cardPatient ? (
                  <p className="vs-eyebrow">
                    {cardPatient.name} · #{cardPatient.id}
                  </p>
                ) : (
                  <p className="vs-eyebrow">MedPilot assistant</p>
                )}
              </div>
            </div>
            <button type="button" aria-label="Close voice result" onClick={() => onView(null)} className="relative z-10 rounded-full p-1 text-slate-500 hover:bg-black/5">
              <X size={16} />
            </button>
          </div>
          <VoiceView key={card.key} view={view} token={token} onView={onView} onOpenPatient={onOpenPatient} onUseInterview={onUseInterview} agent={agent} />
        </section>
      )}

      {error && (
        <p role="alert" className="vs-alert w-72 max-w-full border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-900 shadow">
          {error}
        </p>
      )}
      {active && caption.text && (
        <p className="vs-cap w-72 max-w-full px-3 py-2 text-xs">
          <strong>{caption.who === "you" ? "You: " : "MedPilot: "}</strong>
          {caption.text.slice(-200)}
        </p>
      )}
      {patient && (
        <p className="vs-chip">
          <HeartPulse size={13} className="vs-pulse" aria-hidden="true" />
          Voice patient: {patient.name} #{patient.id}
          <button type="button" aria-label="Clear voice patient" onClick={onClearPatient} className="rounded-full p-1 hover:bg-black/5">
            <X size={12} />
          </button>
        </p>
      )}
      {active && send && (
        <form
          className="vs-type flex w-96 max-w-full items-center gap-2 p-2"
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
            className="min-w-0 flex-1 rounded-lg px-2.5 py-2 text-sm"
          />
          <select aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)} className="rounded-lg px-1 py-2 text-xs">
            {Object.entries(languages).map(([key, l]) => (
              <option key={key} value={key}>
                {l.label}
              </option>
            ))}
          </select>
          <button type="submit" disabled={!typed.trim()} className="vs-send rounded-lg px-3.5 py-2 text-sm font-bold disabled:opacity-50">
            Send
          </button>
        </form>
      )}
      {active && send && !canListen && <p className="w-96 max-w-full rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900 shadow">This browser cannot hear you. Type your request, or use Chrome to speak.</p>}
      <VoiceOrb status={status} active={active} label={LABEL[status]} onClick={active ? stop : start} onDrag={drag} />
    </div>
  );
}
