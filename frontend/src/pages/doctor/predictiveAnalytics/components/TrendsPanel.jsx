import { Panel } from "./riskUi";
import { TrendChart } from "./TrendChart";
import { formatDate } from "./riskFormat";

const TREND_LABEL = {
  rising: { text: "Rising", cls: "bg-slate-100 text-slate-700 ring-slate-200", mark: "↗" },
  falling: { text: "Falling", cls: "bg-slate-100 text-slate-700 ring-slate-200", mark: "↘" },
  no_clear_trend: { text: "No clear trend", cls: "bg-slate-100 text-slate-700 ring-slate-200", mark: "→" },
};

function MeasureCard({ measure }) {
  const trend = TREND_LABEL[measure.trend] ?? TREND_LABEL.no_clear_trend;
  return (
    <article aria-label={`${measure.label} trend`} className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-extrabold text-slate-900">{measure.label}</h4>
        <span className="flex items-center gap-1.5">
          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide ring-1 ${trend.cls}`}>
            <span aria-hidden="true">{trend.mark} </span>
            {trend.text}
          </span>
          {measure.adverse ? <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-800 ring-1 ring-amber-200">Worsening</span> : null}
        </span>
      </header>
      <p className="text-sm text-slate-800">{measure.statement}</p>
      {measure.stale ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800">
          The newest result is from {formatDate(measure.fit.lastDate)}, over a year ago, so this may not reflect today.
        </p>
      ) : null}
      <TrendChart measure={measure} />
    </article>
  );
}

function MissingList({ measures }) {
  if (measures.length === 0) return null;
  return (
    <div className="text-xs text-slate-700">
      <p className="font-bold">Not enough results for a trend</p>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        {measures.map((m) => (
          <li key={m.key}>
            {m.label}: <span className="text-slate-500">{m.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TrendsPanel({ trajectories }) {
  const { data, isLoading, error } = trajectories;
  if (isLoading && !data) return <div className="h-24 animate-pulse rounded-2xl border border-slate-200 bg-white" />;
  if (error) return <p className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-sm font-semibold text-red-700">{error}</p>;
  if (!data) return null;

  const shown = data.measures.filter((m) => m.status === "ok");
  const missing = data.measures.filter((m) => m.status !== "ok");

  return (
    <Panel title="Trends">
      <p className="mb-4 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">{data.caveat}</p>
      {shown.length > 0 ? (
        <div className="mb-4 grid gap-4 md:grid-cols-2">
          {shown.map((m) => (
            <MeasureCard key={m.key} measure={m} />
          ))}
        </div>
      ) : (
        <p className="mb-4 text-sm text-slate-600">No measurement has enough results yet. A trend needs at least 3 results spread over 6 months or more.</p>
      )}
      <MissingList measures={missing} />
    </Panel>
  );
}
