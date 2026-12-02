import { useState } from "react";
import { PerformanceSummary } from "../../../../features/predictive/components/PerformanceSummary";
import { usePerformance } from "../../../../features/predictive/hooks/useRiskSettings";

// "How well is this model doing here?" Collapsed by default; the figures load only when it is opened.
export function ModelPerformancePanel() {
  const [open, setOpen] = useState(false);
  const { data, error, isLoading } = usePerformance(open);

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white shadow-sm" aria-label="Model performance in this clinic">
      <h2 className="text-sm font-bold text-slate-800">
        <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left">
          <span>How well is this model doing here?</span>
          <span aria-hidden="true" className="text-slate-400">{open ? "Hide" : "Show"}</span>
        </button>
      </h2>
      {open && (
        <div className="border-t border-slate-100 p-5">
          {isLoading && <p className="text-sm text-slate-500">Loading…</p>}
          {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
          {data && <PerformanceSummary performance={data} />}
        </div>
      )}
    </section>
  );
}
