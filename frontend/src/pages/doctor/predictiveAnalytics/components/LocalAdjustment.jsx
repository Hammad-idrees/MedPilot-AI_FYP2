import { percent } from "./riskFormat";

// Shown on a condition card when a local recalibration changed the model's score. The original score stays visible.
export function LocalAdjustmentBadge({ condition }) {
  if (!condition.locallyAdjusted) return null;
  return (
    <details className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900" data-testid="local-adjustment">
      <summary className="cursor-pointer font-bold">
        <span aria-hidden="true">⚙ </span>Locally adjusted score
      </summary>
      <p className="mt-1">
        The model&apos;s original score was <b>{percent(condition.rawProbability)}</b>. This clinic&apos;s own outcomes showed the model&apos;s scores run off, so an
        administrator activated an adjustment (number {condition.recalibration?.id}). The adjusted <b>{percent(condition.probability)}</b> is what the bands use. It
        applies to the model score only, never to guideline or published-score results.
      </p>
    </details>
  );
}

const pct = (v) => `${Math.round(v * 100)}%`;

// The model-score bands this category was judged against.
export function ThresholdsLine({ condition }) {
  if (!condition.thresholds) return null;
  const { mediumFrom, highFrom } = condition.thresholds;
  return (
    <p className="text-[11px] text-slate-500" data-testid="bands-used">
      Model score bands used: medium from {pct(mediumFrom)}, high from {pct(highFrom)}.
    </p>
  );
}
