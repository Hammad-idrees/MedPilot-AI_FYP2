const SEGMENT_GRADIENTS = [
  "from-blue-500 to-indigo-500",
  "from-indigo-400 to-violet-400",
  "from-slate-300 to-slate-400",
];

const FALLBACK_GRADIENT = "from-slate-200 to-slate-300";

function gradFor(i) {
  return SEGMENT_GRADIENTS[i] || FALLBACK_GRADIENT;
}

// Only for results that carry percentages (the older external engine); likelihood bands have no shares to split.
export function DifferentialConfidenceBar({ differentials = [] }) {
  if (!differentials.some((d) => typeof d.confidence === "number")) return null;
  // the statistical model's probabilities cover all the diseases it knows and are shown in full in their own chart
  if (differentials.some((d) => typeof d.probability === "number")) return null;

  const total =
    differentials.reduce((s, d) => s + (Number(d.confidence) || 0), 0) || 1;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">
          Confidence distribution
        </span>
        <span className="text-[10px] font-semibold text-slate-500">
          total {Math.round(total)}%
        </span>
      </div>

      <div className="flex h-3 w-full overflow-hidden rounded-full ring-1 ring-slate-100 bg-slate-50">
        {differentials.map((d, i) => {
          const pct = ((Number(d.confidence) || 0) / total) * 100;
          return (
            <div
              key={`${d.rank}-${d.diagnosis}-${i}`}
              className={`h-full bg-linear-to-r ${gradFor(i)} transition-[width] duration-700 ease-out`}
              style={{ width: `${pct}%` }}
              title={`${d.diagnosis} – ${Math.round(d.confidence)}%`}
            />
          );
        })}
      </div>

      <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5">
        {differentials.map((d, i) => (
          <div
            key={`legend-${d.rank}-${d.diagnosis}-${i}`}
            className="flex min-w-0 items-center gap-1.5"
          >
            <span
              className={`h-2.5 w-2.5 shrink-0 rounded-full bg-linear-to-r ${gradFor(i)}`}
            />
            <span className="truncate text-xs text-slate-600">
              <span className="font-semibold text-slate-800">{d.diagnosis}</span>
              <span className="ml-1.5 text-slate-500">
                {Math.round(d.confidence)}%
              </span>
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
