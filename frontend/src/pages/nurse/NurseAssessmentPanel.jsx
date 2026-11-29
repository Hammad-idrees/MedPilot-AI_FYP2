import { useRiskAssessment } from "../../features/predictive/hooks/usePredictive";

const CATEGORY_STYLE = {
  high: "bg-red-50 text-red-700 ring-red-200",
  medium: "bg-amber-50 text-amber-800 ring-amber-200",
  low: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  unknown: "bg-slate-100 text-slate-600 ring-slate-200",
};

const categoryLabel = (category) => (category ? `${category[0].toUpperCase()}${category.slice(1)}` : "Unknown");

function CategoryChip({ category }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ring-1 ${CATEGORY_STYLE[category] ?? CATEGORY_STYLE.unknown}`}>
      {categoryLabel(category)}
    </span>
  );
}

const percent = (probability) => (Number.isFinite(probability) ? `${Math.round(probability * 100)}%` : null);

/**
 * Runs and saves a risk assessment for the selected patient and shows the category for each condition. The assessment is stored under the
 * assigned doctor, who is alerted when a result is high. Mount it with `key={patient.id}` so a result is never shown under another patient.
 */
export function NurseAssessmentPanel({ patient }) {
  const { result, isLoading, error, assess } = useRiskAssessment();

  return (
    <section aria-label="Risk assessment" className="space-y-4">
      <p className="text-sm text-slate-600">
        Runs the risk models on the values already recorded for {patient.fullName} (vitals, lab results and the risk profile), saves the result
        under {patient.assignedDoctor?.fullName ?? "the assigned doctor"}, and alerts them if anything is high.
      </p>

      <button
        type="button"
        onClick={() => assess(patient.id, {})}
        disabled={isLoading}
        className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 disabled:opacity-60"
      >
        {isLoading ? "Running…" : result ? "Run again" : "Run risk assessment"}
      </button>

      {error ? (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      ) : null}

      {result ? (
        <div className="space-y-3" aria-live="polite">
          <div className="flex items-center gap-2">
            <span className="text-sm font-bold text-slate-800">Overall</span>
            <CategoryChip category={result.topCategory} />
            <span className="text-xs text-slate-500">saved to the record</span>
          </div>

          {!result.mlAvailable ? (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              The risk model was not available, so this result uses clinical guidelines and published scores only.
            </p>
          ) : null}

          <ul className="grid gap-3 md:grid-cols-2">
            {result.conditions.map((condition) => (
              <li key={condition.key} className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-bold text-slate-800">{condition.label}</p>
                  <CategoryChip category={condition.category} />
                </div>
                {percent(condition.probability) ? <p className="mt-1 text-xs text-slate-600">Model score {percent(condition.probability)}</p> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
