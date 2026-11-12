import { AlertOctagon, Clock, ShieldCheck } from "lucide-react";
import { LIKELIHOOD_META, URGENCY_META } from "./constants";

const URGENCY_ICON = { emergency: AlertOctagon, urgent_review: Clock, routine: ShieldCheck };

/**
 * Confidence as a 3-segment meter with its label (High / Medium / Low). Results from the older external
 * engine carry a percentage instead, which is shown as it is.
 */
export function ConfidenceMeter({ likelihood, confidence, size = "md" }) {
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
