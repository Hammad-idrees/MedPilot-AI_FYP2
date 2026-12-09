import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, ExternalLink, Radar, RefreshCw, ShieldCheck, XCircle } from "lucide-react";

// Local outbreak activity ("disease radar"): what is spreading in the patient's city, from WHO alerts, NIH Pakistan's
// weekly report and local news (read by Claude, every claim checked against its source), the weather and MedPilot's
// own recent diagnoses. The diagnosis applies a capped factor for HIGH and MEDIUM levels.

const LEVEL_TONE = {
  high: "bg-rose-100 text-rose-800 ring-rose-200",
  medium: "bg-amber-100 text-amber-800 ring-amber-200",
  low: "bg-slate-100 text-slate-600 ring-slate-200",
};
const LEVEL_DOT = { high: "bg-rose-500", medium: "bg-amber-500", low: "bg-slate-300" };

const SOURCE_LABEL = {
  who: "WHO alert",
  nih: "NIH Pakistan report",
  news: "News",
  weather: "Weather",
  air: "Air quality",
  local: "MedPilot cases",
  claude: "NIH report and news (Claude web search)",
};

const when = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : null);

function LevelBadge({ level }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold uppercase ring-1 ring-inset ${LEVEL_TONE[level] || LEVEL_TONE.low}`}>{level}</span>
  );
}

function SourceLine({ s }) {
  return (
    <li className="text-xs text-slate-600">
      <span className="font-medium text-slate-700">{SOURCE_LABEL[s.source] || s.source}</span>
      {s.level ? <span className="text-slate-400"> · {s.level}</span> : null}
      {s.text ? <>: {s.text}</> : null}
      {s.quote ? <span className="italic text-slate-500"> “{s.quote}”</span> : null}
      {s.quoteVerified === true ? (
        <span className="ml-1 inline-flex items-center gap-0.5 text-emerald-700">
          <CheckCircle2 size={11} aria-hidden="true" /> quote checked
        </span>
      ) : s.quoteVerified === false ? (
        <span className="ml-1 text-amber-700">quote not found in the page (level lowered)</span>
      ) : null}
      {s.date ? <span className="text-slate-400"> · {s.date}</span> : null}
      {s.url ? (
        <a href={s.url} target="_blank" rel="noreferrer noopener" className="ml-1 inline-flex items-center gap-0.5 text-blue-700 hover:underline">
          source <ExternalLink size={10} aria-hidden="true" />
        </a>
      ) : null}
    </li>
  );
}

function SourcesStatus({ sourcesOk, sources }) {
  const status = sourcesOk || (sources ? Object.fromEntries(Object.entries(sources).map(([k, v]) => [k, Boolean(v?.ok)])) : null);
  if (!status) return null;
  return (
    <p className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-500">
      {Object.entries(status).map(([k, ok]) => (
        <span key={k} title={sources?.[k]?.error || undefined}>
          {ok ? "✅" : "⚠️"} {SOURCE_LABEL[k] || k}
        </span>
      ))}
    </p>
  );
}

const SOURCE_SHORT = { who: "WHO", claude: "NIH & news", weather: "Weather", air: "Air", local: "Our cases" };

function ago(iso) {
  if (!iso) return null;
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}

/** Compact panel for the case form: active signals in the chosen city, which sources were checked, a refresh and a link to the full radar. */
export function LocalActivityPanel({ radar, isLoading, error, onRefresh, refreshing }) {
  if (error) return <p className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-500">The disease radar could not be loaded; the diagnosis runs without it.</p>;
  if (isLoading && !radar) {
    return (
      <div className="animate-pulse space-y-2 rounded-xl border border-slate-200 bg-white p-3.5" aria-busy="true">
        <div className="h-3 w-2/3 rounded bg-slate-200" />
        <div className="h-8 rounded bg-slate-100" />
      </div>
    );
  }
  if (!radar) return null;
  if (!radar.enabled) return <p className="rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-500">The disease radar is switched off.</p>;

  const active = radar.diseases.filter((d) => d.level !== "low");
  const low = radar.diseases.length - active.length;
  const sources = radar.sources || {};
  const hasData = Boolean(radar.updatedAt) && !radar.stale;
  const status = !radar.updatedAt
    ? { text: "No data", tone: "bg-slate-100 text-slate-600" }
    : radar.stale
      ? { text: "Out of date", tone: "bg-amber-50 text-amber-700" }
      : active.some((d) => d.level === "high")
        ? { text: `${active.length} active`, tone: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-200" }
        : active.length
          ? { text: `${active.length} active`, tone: "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200" }
          : { text: "All clear", tone: "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200" };

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-start justify-between gap-2 px-3.5 pt-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-50 text-sky-700">
            <Radar size={16} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Local disease activity</p>
            <p className="truncate text-sm font-bold text-slate-900">{radar.city.name}</p>
          </div>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.tone}`}>{status.text}</span>
      </div>

      <div className="space-y-2.5 px-3.5 py-3">
        {active.length && hasData ? (
          <ul className="space-y-1.5">
            {active.map((d) => (
              <li key={d.disease} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5">
                <span className="flex min-w-0 items-center gap-2">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${LEVEL_DOT[d.level]}`} aria-hidden="true" />
                  <span className="truncate text-sm font-medium text-slate-800">{d.label}</span>
                  <LevelBadge level={d.level} />
                </span>
                <span className="shrink-0 text-[11px] font-semibold tabular-nums text-blue-700">odds x{d.factor}</span>
              </li>
            ))}
          </ul>
        ) : hasData ? (
          <p className="flex items-start gap-2 rounded-lg bg-emerald-50/70 px-2.5 py-2 text-xs text-emerald-800">
            <ShieldCheck size={14} className="mt-px shrink-0" aria-hidden="true" />
            No unusual disease activity. The diagnosis is not adjusted for location.
          </p>
        ) : (
          <p className="rounded-lg bg-slate-50 px-2.5 py-2 text-xs text-slate-600">
            {radar.stale ? "The radar data is older than 3 days, so it is not used. Press Refresh." : radar.refreshing ? "Gathering sources now…" : "No radar data yet for this city. Press Refresh."}
          </p>
        )}
        {active.length && hasData ? <p className="text-[11px] text-slate-500">These diseases get a small boost in the diagnosis; the symptoms still decide.</p> : null}
        {low > 0 && hasData ? <p className="text-[11px] text-slate-400">+ {low} weak signal{low === 1 ? "" : "s"}, shown on the radar only</p> : null}

        {radar.sources ? (
          <div className="flex flex-wrap gap-1" aria-label="Sources checked">
            {Object.keys(SOURCE_SHORT).filter((k) => sources[k]).map((k) => (
              <span
                key={k}
                title={sources[k]?.ok ? `${SOURCE_LABEL[k]}: checked` : `${SOURCE_LABEL[k]}: ${sources[k]?.error || "not checked"}`}
                className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-medium ${sources[k]?.ok ? "bg-slate-100 text-slate-600" : "bg-slate-50 text-slate-400 line-through decoration-slate-300"}`}
              >
                {sources[k]?.ok ? <CheckCircle2 size={10} className="text-emerald-600" aria-hidden="true" /> : <XCircle size={10} aria-hidden="true" />}
                {SOURCE_SHORT[k]}
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {radar.claudeRun && !radar.claudeRun.allowed && radar.claudeRun.nextAllowed && !radar.claudeRun.freeOnly ? (
        <p className="border-t border-slate-100 bg-slate-50/60 px-3.5 py-1.5 text-[11px] text-slate-500">
          Free sources refreshed. The Claude news search can run again after {when(radar.claudeRun.nextAllowed)}.
        </p>
      ) : null}

      <div className="flex items-center justify-between gap-2 border-t border-slate-100 px-3.5 py-2">
        <span className="text-[11px] text-slate-400">{radar.updatedAt ? `Updated ${ago(radar.updatedAt)}` : radar.refreshing ? "Updating…" : "Never updated"}</span>
        <span className="flex items-center gap-1">
          {onRefresh ? (
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing}
              title="Refreshes WHO, weather, air quality and our cases now (free). The paid Claude search runs only from the Full radar page."
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 disabled:text-slate-400"
            >
              <RefreshCw size={12} className={refreshing ? "animate-spin" : ""} aria-hidden="true" />
              {refreshing ? "Refreshing…" : "Refresh"}
            </button>
          ) : null}
          <Link to="/doctor/disease-radar" className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-blue-700 transition hover:bg-blue-50">
            Full radar
            <ArrowRight size={12} aria-hidden="true" />
          </Link>
        </span>
      </div>
    </div>
  );
}

/** Full radar: every disease with every source, and which sources worked. */
export function RadarDetails({ radar }) {
  if (!radar) return null;
  const claude = radar.sources?.claude;
  return (
    <div className="space-y-3">
      <SourcesStatus sources={radar.sources} />
      {radar.diseases.length ? (
        <ul className="space-y-2">
          {radar.diseases.map((d) => (
            <li key={d.disease} className="rounded-xl border border-slate-200 bg-white px-4 py-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900">{d.label}</span>
                <LevelBadge level={d.level} />
                <span className="text-xs text-slate-500">{d.factor > 1 ? `diagnosis odds x${d.factor}` : "shown only, not applied"}</span>
              </div>
              <ul className="mt-1.5 space-y-1">{d.sources.map((s, i) => <SourceLine key={i} s={s} />)}</ul>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-slate-600">No outbreak signals for this city.</p>
      )}
      {radar.sources?.weather?.ok ? (
        <p className="text-xs text-slate-500">
          Weather: {radar.sources.weather.rainMm} mm rain, mean {radar.sources.weather.meanTempC} °C over {radar.sources.weather.days} days, mosquito risk{" "}
          {radar.sources.weather.risk}.
        </p>
      ) : null}
      {claude?.ok && claude.nihReport ? (
        <p className="text-xs text-slate-500">
          NIH report read:{" "}
          <a href={claude.nihReport.url} target="_blank" rel="noreferrer noopener" className="text-blue-700 hover:underline">
            {claude.nihReport.title || "weekly report"}
            {claude.nihReport.week ? ` (week ${claude.nihReport.week})` : ""}
          </a>
        </p>
      ) : null}
      {claude?.ok && claude.rejected?.length ? (
        <details className="text-xs text-slate-500">
          <summary className="cursor-pointer">{claude.rejected.length} claim(s) from Claude rejected by the checks</summary>
          <ul className="mt-1 list-disc pl-5">
            {claude.rejected.map((r, i) => (
              <li key={i}>
                {r.disease || "?"}: {r.reason}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

const pct = (p) => (p >= 0.9995 ? ">99.9%" : p > 0 && p < 0.001 ? "<0.1%" : `${(Math.round(p * 1000) / 10).toFixed(1)}%`);

/** What the outbreak changed: each raised disease (and the top one) with and without the local signal. */
function ImpactTable({ impact, city }) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-sky-100 bg-white">
      <p className="border-b border-sky-50 px-4 py-2 text-xs font-semibold text-sky-900">Impact on this diagnosis</p>
      <table className="w-full text-sm">
        <thead className="bg-sky-50/50 text-left text-[10px] uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-1.5 font-semibold">Disease</th>
            <th className="px-3 py-1.5 text-right font-semibold">Without outbreak</th>
            <th className="px-3 py-1.5 text-right font-semibold">With {city || "outbreak"}</th>
            <th className="px-4 py-1.5 text-right font-semibold">Change</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {impact.map((r) => {
            const diff = (r.probability - r.probabilityWithoutOutbreak) * 100;
            const tone = diff > 0.05 ? "text-rose-700" : diff < -0.05 ? "text-slate-500" : "text-slate-400";
            return (
              <tr key={r.disease}>
                <td className="px-4 py-1.5">
                  <span className="font-medium text-slate-800">{r.label}</span>
                  {r.factor > 1 ? <span className="ml-1.5 text-[11px] text-sky-700">x{r.factor}</span> : <span className="ml-1.5 text-[11px] text-slate-400">not raised</span>}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{pct(r.probabilityWithoutOutbreak)}</td>
                <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-slate-900">{pct(r.probability)}</td>
                <td className={`px-4 py-1.5 text-right text-xs font-semibold tabular-nums ${tone}`}>
                  {Math.abs(diff) < 0.05 ? "no change" : `${diff > 0 ? "+" : ""}${diff.toFixed(1)} pts`}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <p className="px-4 py-2 text-[11px] text-slate-500">
        A disease that is unlikely from the symptoms stays unlikely: the outbreak multiplies its odds, it does not add a fixed amount.
      </p>
    </div>
  );
}

/** In the diagnosis report: which outbreak factors were applied for this case, and why. */
export function OutbreakContext({ outbreak, top }) {
  const radar = outbreak?.radar;
  if (!outbreak || (!radar && !outbreak.applied?.length)) return null;
  const applied = outbreak.applied || [];
  const byDisease = Object.fromEntries((radar?.diseases || []).map((d) => [d.disease, d]));
  const shift = (top || []).find((t) => t.probabilityWithoutOutbreak != null);
  return (
    <div className="rounded-2xl border border-sky-200 bg-sky-50/60 p-5 shadow-sm">
      <h4 className="flex items-center gap-1.5 text-base font-semibold text-sky-900">
        <Radar size={17} aria-hidden="true" />
        Local outbreak context: {outbreak.city || radar?.city}
      </h4>
      {applied.length ? (
        <>
          <ul className="mt-3 space-y-2">
            {applied.map((a) => (
              <li key={a.disease} className="rounded-xl border border-sky-100 bg-white px-4 py-2.5 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-slate-900">{a.label}</span>
                  {byDisease[a.disease] ? <LevelBadge level={byDisease[a.disease].level} /> : null}
                  <span className="text-xs tabular-nums text-slate-600">odds x{a.factor}</span>
                </div>
                {byDisease[a.disease]?.sources?.length ? (
                  <ul className="mt-1 space-y-0.5">{byDisease[a.disease].sources.map((s, i) => <SourceLine key={i} s={s} />)}</ul>
                ) : null}
              </li>
            ))}
          </ul>
          {outbreak.impact?.length ? (
            <ImpactTable impact={outbreak.impact} city={outbreak.city || radar?.city} />
          ) : shift ? (
            <p className="mt-2 text-xs text-slate-600">
              {shift.label}: {Math.round(shift.probability * 1000) / 10}% with the outbreak signal, {Math.round(shift.probabilityWithoutOutbreak * 1000) / 10}%
              without it.
            </p>
          ) : null}
        </>
      ) : (
        <p className="mt-1 text-sm text-slate-700">
          {radar?.stale
            ? "The radar data is older than 3 days, so no outbreak adjustment was made."
            : radar?.updatedAt
              ? "No active outbreak signal for this city: the result is not adjusted."
              : "The radar has no data for this city yet: the result is not adjusted."}
        </p>
      )}
      <div className="mt-2 space-y-1 border-t border-sky-100 pt-2 text-[11px] text-slate-500">
        {radar?.updatedAt ? <p>Radar data as of {when(radar.updatedAt)}.</p> : null}
        <SourcesStatus sourcesOk={radar?.sourcesOk} />
        <p>Raises the likelihood of communicable diseases only, by at most x2.5: the symptoms still decide. Levels are set by our rules, not learned from data.</p>
      </div>
    </div>
  );
}
