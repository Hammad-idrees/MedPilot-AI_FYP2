import { ListChecks, Siren } from "lucide-react";
import { ConfidenceMeter, SeverityBadge, UrgencyChip } from "./ClinicalBadges";

function Stat({ icon: Icon, label, value, tone = "slate" }) {
  const tones = {
    slate: "bg-white text-slate-900 ring-slate-200",
    rose: "bg-rose-50 text-rose-700 ring-rose-200",
    emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  };
  return (
    <div className={`flex items-center gap-3 rounded-xl px-4 py-3 ring-1 ring-inset ${tones[tone]}`}>
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/80 shadow-sm ring-1 ring-slate-200/70">
        <Icon size={18} aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <dt className="text-xs font-medium text-slate-500">{label}</dt>
        <dd className="text-lg font-bold leading-tight">{value}</dd>
      </div>
    </div>
  );
}

// The answer at a glance: the most likely diagnosis with its confidence and urgency, and the key counts.
export function StatsStrip({ support }) {
  const diffs = support?.differentials || [];
  const top = diffs[0];
  const flags = support?.urgentFlags?.length || 0;
  if (!top) return null;

  return (
    <div className="grid gap-4 rounded-2xl bg-linear-to-br from-blue-50 via-white to-sky-50 p-5 ring-1 ring-blue-100 lg:grid-cols-[1fr_auto]">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-blue-700">Most likely diagnosis</p>
        <h4 className="mt-1 text-2xl font-bold leading-tight text-slate-900">{top.diagnosis}</h4>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <ConfidenceMeter likelihood={top.likelihood} confidence={top.confidence} probability={top.probability} size="lg" />
          <UrgencyChip urgency={top.urgency} />
          <SeverityBadge severity={top.severity} />
        </div>
        {top.likelihoodBasis ? <p className="mt-2 text-sm text-slate-600">{top.likelihoodBasis}</p> : null}
      </div>
      <dl className="grid grid-cols-2 gap-3 self-start lg:w-64 lg:grid-cols-1">
        <Stat icon={ListChecks} label="Diagnoses considered" value={diffs.length} />
        <Stat icon={Siren} label="Red flags" value={flags || "None"} tone={flags ? "rose" : "emerald"} />
      </dl>
    </div>
  );
}
