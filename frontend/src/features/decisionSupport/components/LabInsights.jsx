import { useState } from "react";
import { BookMarked, Bot, Info, Lightbulb, Microscope, Sparkles, TrendingDown, TrendingUp } from "lucide-react";
import { Alert } from "../../../components/ui/Alert";
import { useAuth } from "../../auth/context/AuthContext";
import { explainLabsWithAi } from "../services/decisionSupportService";
import { PRIORITY, fmtDate, num } from "./labResultMeta";
import { ResultRow } from "./labResultParts";

/** A small line chart of a test over time, with the normal range shaded. Decorative: the text says the same. */
function Sparkline({ series, refLow, refHigh, tone }) {
  const values = series.map((p) => p.value);
  const lo = num(refLow);
  const hi = num(refHigh);
  const min = Math.min(...values, lo ?? Infinity);
  const max = Math.max(...values, hi ?? -Infinity);
  const pad = (max - min) * 0.15 || 1;
  const W = 220;
  const H = 64;
  const y = (v) => H - 6 - ((v - (min - pad)) / (max - min + 2 * pad)) * (H - 12);
  const x = (i) => 8 + (i * (W - 16)) / Math.max(1, series.length - 1);
  const stroke = tone === "improving" ? "#059669" : "#e11d48";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-16 w-full max-w-60" aria-hidden="true">
      {lo !== null || hi !== null ? (
        <rect x="0" width={W} y={y(hi ?? max + pad)} height={Math.max(0, y(lo ?? min - pad) - y(hi ?? max + pad))} fill="#d1fae5" />
      ) : null}
      <polyline fill="none" stroke={stroke} strokeWidth="2.5" strokeLinejoin="round" points={series.map((p, i) => `${x(i)},${y(p.value)}`).join(" ")} />
      {series.map((p, i) => (
        <circle key={i} cx={x(i)} cy={y(p.value)} r={i === series.length - 1 ? 4 : 2.5} fill={stroke} />
      ))}
    </svg>
  );
}

export function TrendCard({ trend }) {
  const improving = trend.tone === "improving";
  const priority = PRIORITY[trend.urgency] ?? PRIORITY.routine;
  const PriorityIcon = priority.icon;
  const Arrow = trend.change.to < trend.change.from ? TrendingDown : TrendingUp;
  return (
    <article
      aria-label={`Trend: ${trend.title}`}
      className={`relative overflow-hidden rounded-2xl border bg-white shadow-sm ${improving ? "border-emerald-200" : "border-slate-200"}`}
    >
      <span className={`absolute inset-y-0 left-0 w-1.5 ${improving ? "bg-emerald-500" : priority.rail}`} aria-hidden="true" />
      <div className="grid gap-4 py-4 pl-6 pr-5 md:grid-cols-[minmax(0,1fr)_240px]">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            {improving ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">Improving</span>
            ) : (
              <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${priority.chip}`}>
                <PriorityIcon size={13} aria-hidden="true" />
                {priority.label}
              </span>
            )}
            <h4 className="text-base font-semibold text-slate-900">{trend.title}</h4>
          </div>
          <p className={`flex items-center gap-1.5 text-sm font-semibold ${improving ? "text-emerald-700" : "text-rose-700"}`}>
            <Arrow size={16} aria-hidden="true" />
            {trend.change.text}
          </p>
          <p className="text-sm leading-relaxed text-slate-700">{trend.rationale}</p>
          <ol className="list-decimal space-y-0.5 pl-5 text-sm text-slate-700 marker:text-slate-400">
            {trend.suggestedTests.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ol>
        </div>
        <div className="self-center">
          <Sparkline series={trend.series} refLow={trend.refLow} refHigh={trend.refHigh} tone={trend.tone} />
          <p className="mt-1 text-[11px] text-slate-500">
            {trend.series.length} results, {fmtDate(trend.series[0].reportDate)} to {fmtDate(trend.series[trend.series.length - 1].reportDate)}
            {trend.refLow != null || trend.refHigh != null ? " · green band = normal range" : ""}
          </p>
        </div>
      </div>
      <footer className="flex items-center gap-1.5 border-t border-slate-100 bg-slate-50/60 py-2 pl-6 pr-5 text-xs text-slate-500">
        <BookMarked size={13} aria-hidden="true" />
        Source: {trend.basis}
      </footer>
    </article>
  );
}

/** Abnormal results that no pattern or trend rule explains: shown so nothing abnormal is hidden. */
export function OtherAbnormal({ results }) {
  if (!results?.length) return null;
  return (
    <section aria-label="Other abnormal results" className="space-y-3 rounded-2xl border border-amber-200 bg-amber-50/40 p-4">
      <div>
        <h4 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          <Info size={18} className="text-amber-600" aria-hidden="true" />
          Other abnormal results ({results.length})
        </h4>
        <p className="mt-0.5 text-sm text-slate-600">No rule explains these. Review them yourself, or ask the AI to explain them with the rest of the results.</p>
      </div>
      <ul className="grid gap-2.5 md:grid-cols-2">
        {results.map((f) => (
          <ResultRow key={f.testCode} f={f} />
        ))}
      </ul>
    </section>
  );
}

function Bullets({ title, items, tone = "text-slate-700" }) {
  if (!items?.length) return null;
  return (
    <div>
      <h5 className="text-xs font-semibold text-violet-900">{title}</h5>
      <ul className={`mt-1 list-disc space-y-0.5 pl-5 text-sm ${tone}`}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}

/** The AI's explanation of all the results together. Called only when the doctor clicks (each call is billed). */
export function LabAiExplanation({ patientId }) {
  const { token } = useAuth();
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult((await explainLabsWithAi(token, patientId)).explanation);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  if (!result) {
    return (
      <div className="space-y-2 rounded-2xl border border-dashed border-violet-300 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={ask}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-xl bg-linear-to-r from-violet-600 to-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:from-violet-700 hover:to-indigo-700 disabled:cursor-wait disabled:opacity-70"
          >
            <Sparkles size={16} aria-hidden="true" />
            {busy ? "The AI is reading the results…" : "Explain all results with AI"}
          </button>
          <p className="text-xs text-slate-500">Reads every result with the patient&apos;s conditions and medicines, including results no rule covers. About $0.02.</p>
        </div>
        {error ? (
          <Alert tone="error" title="The AI could not answer">
            {error.message}
          </Alert>
        ) : null}
      </div>
    );
  }

  return (
    <section aria-label="AI explanation of the results" className="space-y-4 rounded-2xl border border-violet-200 bg-violet-50/50 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <Bot size={18} className="text-violet-700" aria-hidden="true" />
        <h4 className="text-base font-semibold text-violet-900">AI explanation of the results</h4>
        <span className="ml-auto text-[11px] text-violet-700">{result.model}</span>
      </div>
      {result.overview ? <p className="text-[15px] leading-relaxed text-slate-800">{result.overview}</p> : null}

      {result.keyFindings.length ? (
        <div className="space-y-2.5">
          {result.keyFindings.map((f) => {
            const p = PRIORITY[f.urgency] ?? PRIORITY.routine;
            const Icon = p.icon;
            return (
              <div key={f.title} className="rounded-xl bg-white p-3.5 ring-1 ring-inset ring-violet-100">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${p.chip}`}>
                    <Icon size={12} aria-hidden="true" />
                    {p.label}
                  </span>
                  <h5 className="text-sm font-semibold text-slate-900">{f.title}</h5>
                </div>
                <p className="mt-1 text-sm leading-relaxed text-slate-700">{f.explanation}</p>
                {f.tests.length ? <p className="mt-1 text-xs text-slate-500">Results: {f.tests.join(", ")}</p> : null}
              </div>
            );
          })}
        </div>
      ) : null}

      {result.possibleExplanations.length ? (
        <div>
          <h5 className="flex items-center gap-1.5 text-xs font-semibold text-violet-900">
            <Lightbulb size={14} aria-hidden="true" /> Possible explanations
          </h5>
          <ul className="mt-1 space-y-1.5">
            {result.possibleExplanations.map((e) => (
              <li key={e.explanation} className="text-sm text-slate-700">
                <span className="font-medium text-slate-900">{e.explanation}</span>
                {e.basedOn ? <span className="text-slate-500"> (based on {e.basedOn})</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-3">
        <Bullets title="Next steps" items={result.nextSteps} />
        <Bullets title="Reassuring" items={result.reassuring} tone="text-emerald-800" />
        <Bullets title="Caveats" items={result.caveats} tone="text-amber-900" />
      </div>
      <p className="flex items-center gap-1.5 text-[11px] text-violet-800/80">
        <Microscope size={13} aria-hidden="true" />
        {result.note}
      </p>
    </section>
  );
}
