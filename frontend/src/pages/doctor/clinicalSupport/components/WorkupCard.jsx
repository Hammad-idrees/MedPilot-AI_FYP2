import { CalendarClock, ClipboardList, Pill, TriangleAlert } from "lucide-react";

// Investigations and management from the AI's answer, as two clearly headed panels side by side.

function Panel({ icon: Icon, title, children }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <h4 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
        <Icon size={18} className="text-blue-600" aria-hidden="true" />
        {title}
      </h4>
      {children}
    </div>
  );
}

export function InvestigationsCard({ investigations = [] }) {
  if (!investigations.length) return null;
  return (
    <Panel icon={ClipboardList} title="Recommended investigations">
      <p className="-mt-2 mb-3 text-xs text-slate-500">Most useful first</p>
      <ol className="space-y-2">
        {investigations.map((inv, i) => (
          <li key={i} className="flex items-start gap-3 text-sm leading-snug text-slate-700">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-700">{i + 1}</span>
            <span className="pt-0.5">{inv}</span>
          </li>
        ))}
      </ol>
    </Panel>
  );
}

function Block({ icon: Icon, title, tone = "slate", children }) {
  const tones = {
    slate: "bg-slate-50 ring-slate-200 text-slate-800",
    amber: "bg-amber-50 ring-amber-200 text-amber-900",
  };
  return (
    <div className={`rounded-xl p-4 ring-1 ring-inset ${tones[tone]}`}>
      <h5 className="mb-1 flex items-center gap-1.5 text-sm font-semibold">
        <Icon size={15} aria-hidden="true" />
        {title}
      </h5>
      <p className="text-sm leading-relaxed opacity-90">{children}</p>
    </div>
  );
}

export function ManagementCard({ treatmentGuidance, followUp }) {
  const firstLine = treatmentGuidance?.firstLine;
  const notes = treatmentGuidance?.notes;
  if (!firstLine && !notes && !followUp) return null;
  return (
    <Panel icon={Pill} title="Management plan">
      <div className="space-y-3">
        {firstLine ? (
          <Block icon={Pill} title="Initial management">
            {firstLine}
          </Block>
        ) : null}
        {notes ? (
          <Block icon={TriangleAlert} title="Cautions and what would change the plan" tone="amber">
            {notes}
          </Block>
        ) : null}
        {followUp ? (
          <Block icon={CalendarClock} title="Follow-up">
            {followUp}
          </Block>
        ) : null}
      </div>
    </Panel>
  );
}
