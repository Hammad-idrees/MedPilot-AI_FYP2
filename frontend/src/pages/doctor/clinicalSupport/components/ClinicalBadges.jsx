import { AlertOctagon, Clock, ShieldCheck } from "lucide-react";
import { LIKELIHOOD_META, URGENCY_META, formatProbability } from "./constants";

const URGENCY_ICON = { emergency: AlertOctagon, urgent_review: Clock, routine: ShieldCheck };

/** A calibrated probability from the statistical model, as a bar and a percentage. */
export function ProbabilityMeter({ probability, size = "md" }) {
  const text = formatProbability(probability);
  const width = Math.max(2, Math.round(Math.min(1, Math.max(0, probability)) * 100));
  const tone = probability >= 0.7 ? "bg-emerald-500" : probability >= 0.4 ? "bg-amber-400" : "bg-slate-400";
  return (
    <span className="inline-flex items-center gap-2" aria-label={`${text} probability (statistical model)`}>
      <span className={`block overflow-hidden rounded-full bg-slate-200 ${size === "lg" ? "h-2 w-28" : "h-1.5 w-20"}`} aria-hidden="true">
        <span className={`block h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
      </span>
      <span className={`${size === "lg" ? "text-sm" : "text-xs"} font-semibold text-slate-700`}>{text} probability</span>
    </span>
  );
}

/**
 * Confidence as a 3-segment meter with its label (High / Medium / Low). A result from the statistical model
 * shows its calibrated probability; results from the older external engine carry a percentage, shown as it is.
 */
export function ConfidenceMeter({ likelihood, confidence, probability, size = "md" }) {
  if (typeof probability === "number") return <ProbabilityMeter probability={probability} size={size} />;
  const meta = LIKELIHOOD_META[likelihood];
  if (!meta) {
    return typeof confidence === "number" ? (
      <span className="text-sm font-semibold text-slate-700">{Math.round(confidence)}% confidence</span>
    ) : null;
  }
  const seg = size === "lg" ? "h-2 w-7" : "h-1.5 w-5";
  return (
    <span className="inline-flex items-center gap-2" title={meta.definition} aria-label={`${meta.label} confidence`}>
      <span className="flex gap-1" aria-hidden="true">
        {[1, 2, 3].map((step) => (
          <span key={step} className={`${seg} rounded-full ${step <= meta.level ? meta.fill : "bg-slate-200"}`} />
        ))}
      </span>
      <span className={`${size === "lg" ? "text-sm" : "text-xs"} font-semibold ${meta.text}`}>{meta.label} confidence</span>
    </span>
  );
}

const SEVERITY_TONE = {
  danger: "bg-rose-600 text-white",
  warning: "bg-amber-100 text-amber-900 ring-1 ring-inset ring-amber-300",
  ok: "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200",
};

/** The severity level of a diagnosis by clinical criteria (e.g. "Dengue with warning signs", "CURB-65 2"). */
export function SeverityBadge({ severity }) {
  if (!severity?.label) return null;
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${SEVERITY_TONE[severity.tone] || SEVERITY_TONE.ok}`}>
      {severity.label}
    </span>
  );
}

export function UrgencyChip({ urgency }) {
  const key = URGENCY_META[urgency] ? urgency : "routine";
  const meta = URGENCY_META[key];
  const Icon = URGENCY_ICON[key];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${meta.chip}`}>
      <Icon size={12} strokeWidth={2.5} aria-hidden="true" />
      {meta.label}
    </span>
  );
}
