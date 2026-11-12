import { LIKELIHOOD_META } from "./constants";
import { ConfidenceMeter } from "./ClinicalBadges";

// How each confidence level is decided, so "Medium" reads as a defined category, not a vague score.
export function LikelihoodLegend() {
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-3">
      <p className="mb-2 text-xs font-semibold text-slate-500">How confidence is graded</p>
      <dl className="grid gap-3 sm:grid-cols-3">
        {Object.entries(LIKELIHOOD_META).map(([key, meta]) => (
          <div key={key}>
            <dt>
              <ConfidenceMeter likelihood={key} />
            </dt>
            <dd className="mt-1 text-xs leading-snug text-slate-500">{meta.definition}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
