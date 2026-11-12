import { useState } from "react";
import { useAuth } from "../../../../features/auth/context/AuthContext";
import { runWhatIf } from "../../../../features/predictive/services/predictiveService";
import { CategoryBadge } from "./riskUi";
import { WHAT_IF_FIELDS, collectChanges } from "./whatIfFields";

const pct = (p) => `${Math.round(p * 100)}%`;
const signed = (delta) => (delta === 0 ? "no change" : `${delta > 0 ? "+" : "−"}${Math.abs(Math.round(delta * 100))} points`);

function Result({ result }) {
  if (!result.available) {
    return (
      <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800">
        The comparison could not be made: {result.reason}. This does not mean the changes would make no difference.
      </p>
    );
  }
  return (
    <div className="space-y-3">
      {result.unchanged.length > 0 ? (
        <p className="text-xs text-slate-500">
          {result.unchanged.join(", ")} already matched the record, so {result.unchanged.length === 1 ? "it" : "they"} changed nothing.
        </p>
      ) : null}
      <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
        {result.conditions.map((c) => (
          <li key={c.key} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <span className="text-sm font-semibold text-slate-800">{c.label}</span>
            <span className="flex items-center gap-2 text-sm text-slate-600">
              <CategoryBadge category={c.beforeCategory} />
              <span className="tabular-nums">{pct(c.before)}</span>
              <span aria-hidden="true">→</span>
              <span className="sr-only">changes to</span>
              <CategoryBadge category={c.afterCategory} />
              <span className="tabular-nums font-semibold text-slate-900">{pct(c.after)}</span>
              <span className={`text-xs font-semibold ${c.delta < 0 ? "text-emerald-700" : c.delta > 0 ? "text-red-700" : "text-slate-500"}`}>({signed(c.delta)})</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function WhatIfPanel({ patientId, currentValues = {} }) {
  const { token } = useAuth();
  const [values, setValues] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(null);

  const changes = collectChanges(values);
  const canRun = Object.keys(changes).length > 0 && !busy;

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await runWhatIf(token, patientId, changes));
    } catch (e) {
      setResult(null);
      setError(e?.message || "The comparison failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="What if" className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div>
        <h3 className="text-sm font-bold text-slate-900">What if…</h3>
        <p className="mt-0.5 text-xs text-slate-500">
          Try different values to see how much the model&apos;s scores depend on them. Nothing is saved to the record.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {WHAT_IF_FIELDS.map((f) => (
          <label key={f.key} className="space-y-1">
            <span className="text-[12px] font-medium text-slate-600">
              {f.label} ({f.unit})
            </span>
            <input
              type="number"
              inputMode="decimal"
              min={f.min}
              max={f.max}
              step={f.step}
              value={values[f.key] ?? ""}
              placeholder={currentValues[f.key] != null ? `now ${currentValues[f.key]}` : "from the record"}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
            />
          </label>
        ))}
      </div>

      <button
        type="button"
        onClick={run}
        disabled={!canRun}
        className="rounded-xl bg-blue-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Comparing…" : "Compare"}
      </button>

      {error ? (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      ) : null}

      {result ? (
        <>
          <Result result={result} />
          <p className="rounded-xl bg-slate-100 px-4 py-3 text-xs text-slate-600">{result.disclaimer}</p>
        </>
      ) : null}
    </section>
  );
}
