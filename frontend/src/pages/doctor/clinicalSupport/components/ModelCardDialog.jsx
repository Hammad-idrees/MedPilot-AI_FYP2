import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useDiagnosisModelCard } from "../../../../features/clinicalSupport/hooks/useDiagnosisModelCard";

const FAMILY = {
  naive_bayes: "Naive Bayes",
  logistic_regression: "Logistic regression",
  random_forest: "Random forest",
  gradient_boosting: "Gradient boosting (XGBoost)",
  svm: "SVM",
  knn: "k-nearest neighbours",
  neural_network: "Neural network",
  ensemble: "Ensemble (NB + LR)",
  stacking: "Stacking ensemble",
};
const CAL = { none: "None", temperature: "Temperature scaling", sigmoid: "Sigmoid (Platt)", isotonic: "Isotonic" };
const pct = (v) => (typeof v === "number" ? `${Math.round(v * 1000) / 10}%` : "–");
const num = (v, d = 3) => (typeof v === "number" ? v.toFixed(d) : "–");

function Metric({ label, value, note }) {
  return (
    <div className="rounded-xl bg-slate-50 px-4 py-3 ring-1 ring-inset ring-slate-200">
      <dt className="text-xs font-medium text-slate-500">{label}</dt>
      <dd className="text-xl font-bold text-slate-900">{value}</dd>
      {note ? <dd className="text-[11px] text-slate-500">{note}</dd> : null}
    </div>
  );
}

function ReliabilityChart({ calibration, selected }) {
  const points = (method) => (calibration?.[method]?.realistic?.reliability || []).filter((b) => b.n >= 10);
  const series = [{ key: "none", name: "Without calibration" }, ...(selected !== "none" ? [{ key: selected, name: CAL[selected] }] : [])];
  // one row per bin centre so both lines share the x axis
  const rows = new Map();
  for (const s of series) {
    for (const b of points(s.key)) {
      const x = Math.round(b.confidence * 100) / 100;
      rows.set(x, { ...(rows.get(x) || { x }), [s.key]: b.accuracy });
    }
  }
  const data = [...rows.values()].sort((a, b) => a.x - b.x);
  if (!data.length) return null;
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: -8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="x" type="number" domain={[0, 1]} tick={{ fontSize: 10 }} label={{ value: "Predicted probability", position: "insideBottom", offset: -4, fontSize: 10 }} />
          <YAxis domain={[0, 1]} tick={{ fontSize: 10 }} />
          <ReferenceLine segment={[{ x: 0, y: 0 }, { x: 1, y: 1 }]} stroke="#94a3b8" strokeDasharray="5 4" />
          <Tooltip formatter={(v) => pct(v)} labelFormatter={(x) => `Predicted ${pct(x)}`} />
          <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 11 }} />
          {series.map((s, i) => (
            <Line key={s.key} dataKey={s.key} name={s.name} stroke={i === 0 ? "#94a3b8" : "#2563eb"} strokeWidth={2} dot={{ r: 3 }} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

function CardBody({ card }) {
  const ev = card.evaluation || {};
  const nested = ev.nested_cv || {};
  const three = ev.robustness_with_overlap?.["3"] || ev.robustness_by_symptom_count?.["3"] || {};
  const chosen = ev.abstention?.chosen || {};
  const sel = card.selected_model || {};
  const tempering = ev.tempering;
  return (
    <div className="space-y-6">
      <section>
        <p className="text-sm text-slate-700">
          <span className="font-semibold">{sel.description}</span>, version <span className="font-mono text-xs">{card.version}</span>, trained{" "}
          {card.trained_on}. Chosen from four candidate models by a rule fixed in advance (lowest log loss in nested cross-validation).
        </p>
      </section>

      <section aria-labelledby="mc-headline">
        <h3 id="mc-headline" className="mb-2 text-sm font-semibold text-slate-900">Accuracy (nested cross-validation, held-out cases)</h3>
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Metric label="Correct disease first, realistic entry" value={pct(three.top1_accuracy)} note="3 symptoms + 1 of another disease" />
          <Metric label="Correct disease in top 3, realistic entry" value={pct(three.top3_accuracy)} />
          <Metric label="Correct first, full description" value={pct(nested.top1_accuracy)} note="optimistic" />
          <Metric label="Calibration error (ECE)" value={num(three.ece ?? nested.ece)} note="before tempering; 0 = perfect" />
        </dl>
        <p className="mt-2 text-xs text-slate-500">
          Uncertain below {pct(chosen.threshold)} for the top disease: on realistic entries that keeps {pct(chosen.accuracy_answered)} accuracy on{" "}
          {pct(chosen.coverage)} of cases.
        </p>
      </section>

      {tempering ? (
        <section aria-labelledby="mc-tempering">
          <h3 id="mc-tempering" className="mb-1 text-sm font-semibold text-slate-900">Why no disease shows near 100%</h3>
          <p className="text-sm text-slate-700">
            In the public training data each disease is an almost fixed symptom list, so the model would state near-certainty for classic
            presentations. Real patients overlap far more, so the probabilities shown are softened (temperature {tempering.shift_temperature};
            the data alone would support {tempering.fitted_on_hardest_entries}). The ranking and accuracy are unchanged; the percentages are
            deliberately cautious.
          </p>
        </section>
      ) : null}

      <section aria-labelledby="mc-compare">
        <h3 id="mc-compare" className="mb-2 text-sm font-semibold text-slate-900">Model comparison</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-120 text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500">
                <th scope="col" className="py-1.5 pr-3">Model</th>
                <th scope="col" className="py-1.5 pr-3">Top-1</th>
                <th scope="col" className="py-1.5 pr-3">Top-3</th>
                <th scope="col" className="py-1.5 pr-3">Log loss</th>
                <th scope="col" className="py-1.5 pr-3">Brier</th>
                <th scope="col" className="py-1.5">Training</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(ev.model_comparison || {})
                .sort(([, a], [, b]) => a.log_loss - b.log_loss)
                .map(([family, m]) => (
                <tr key={family} className={`border-b border-slate-100 ${family === sel.family ? "font-semibold text-slate-900" : "text-slate-700"}`}>
                  <td className="py-1.5 pr-3">
                    {FAMILY[family] || family}
                    {family === sel.family ? " (selected)" : ""}
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums">{pct(m.top1_accuracy)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{pct(m.top3_accuracy)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{num(m.log_loss)}</td>
                  <td className="py-1.5 pr-3 tabular-nums">{num(m.brier)}</td>
                  <td className="py-1.5 tabular-nums">{typeof m.fit_seconds === "number" ? `${m.fit_seconds} s` : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-1 text-xs text-slate-500">Sorted by log loss (quality of the probabilities), the selection rule&apos;s measure.</p>
        {ev.mcnemar ? (
          <p className="mt-2 text-xs text-slate-500">
            McNemar test, {FAMILY[ev.mcnemar.best] || ev.mcnemar.best} (best log loss) against each model:{" "}
            {Object.entries(ev.mcnemar.versus)
              .map(([f, r]) => `${FAMILY[f] || f} p = ${num(r.p_value, 3)}${r.significant_at_0_05 ? " (significant)" : ""}`)
              .join("; ")}
            .
          </p>
        ) : null}
      </section>

      <section aria-labelledby="mc-calibration">
        <h3 id="mc-calibration" className="mb-1 text-sm font-semibold text-slate-900">Calibration: is a stated probability right that often?</h3>
        <p className="mb-2 text-xs text-slate-500">
          Realistic held-out entries (3 symptoms plus one of another disease), before tempering. Points on the dashed line are perfectly calibrated.
        </p>
        <ReliabilityChart calibration={ev.calibration_comparison} selected={sel.calibration} />
      </section>

      <section aria-labelledby="mc-data">
        <h3 id="mc-data" className="mb-1 text-sm font-semibold text-slate-900">Training data</h3>
        <p className="text-sm text-slate-700">
          Kaggle <i>Disease Symptom Prediction</i> ({card.data?.itachi?.distinct_cases_used} distinct cases after removing{" "}
          {card.data?.itachi?.duplicates_removed} duplicates) and <i>Symptom2Disease</i> ({card.data?.s2d?.cases_used} patient-style sentences).
        </p>
      </section>

      <section aria-labelledby="mc-limits">
        <h3 id="mc-limits" className="mb-1 text-sm font-semibold text-slate-900">Limitations</h3>
        <ul className="list-disc space-y-1 pl-5 text-sm text-slate-700">
          {(card.limitations || []).map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      </section>
      <p className="text-xs text-slate-500">The full evaluation report is in docs/diagnosis-model-evaluation.md.</p>
    </div>
  );
}

/** The statistical model's card: what it is, what it was trained on, and how well it does. */
export function ModelCardDialog({ open, onClose }) {
  const { card, isLoading, error } = useDiagnosisModelCard(open);
  const closeRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    closeRef.current?.focus();
    const onKey = (e) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 md:p-10" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="model-card-title"
        className="w-full max-w-4xl rounded-2xl bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-100 px-6 py-4">
          <h2 id="model-card-title" className="text-lg font-semibold text-slate-900">
            Model card: statistical diagnosis model
          </h2>
          <button ref={closeRef} type="button" onClick={onClose} className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100" aria-label="Close model card">
            <X size={18} aria-hidden="true" />
          </button>
        </header>
        <div className="px-6 py-5">
          {isLoading ? <p className="text-sm text-slate-500">Loading the model card…</p> : null}
          {error ? <p className="text-sm text-red-700">Could not load the model card: {error.message || "request failed"}</p> : null}
          {card ? <CardBody card={card} /> : null}
        </div>
      </div>
    </div>
  );
}
