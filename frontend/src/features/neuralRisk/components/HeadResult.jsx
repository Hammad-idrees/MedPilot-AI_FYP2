import { describeSet, featureLabel, formatPercent } from "../utils/neuralRisk";

const list = (names) => (names.length ? names.map(featureLabel).join(", ") : "none");

export function HeadResult({ label, head }) {
  const coverage = typeof head.conformalAlpha === "number" ? Math.round((1 - head.conformalAlpha) * 100) : null;
  return (
    <section aria-label={`${label} result`} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <h3 className="text-sm font-bold text-slate-800">{label}</h3>
      <p className="mt-1 text-2xl font-bold text-slate-900">{formatPercent(head.probability)}</p>
      <p className="text-xs text-slate-500">resemblance to current disease</p>
      <p className="mt-2 text-sm text-slate-700">
        Prediction set{coverage != null ? ` (${coverage}% target coverage)` : ""}: <strong>{describeSet(head.conformalSet)}</strong>
      </p>
      <p className="mt-2 text-xs text-slate-600">Read: {list(head.inputsUsed)}</p>
      <p className="text-xs text-slate-600">
        Imputed (typical value of the training data used instead): <strong>{list(head.inputsImputed)}</strong>
      </p>
    </section>
  );
}
