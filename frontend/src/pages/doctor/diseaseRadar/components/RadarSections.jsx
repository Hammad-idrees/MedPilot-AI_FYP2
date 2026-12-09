import { useState } from "react";
import {
  Activity, AlertTriangle, Bot, CheckCircle2, ChevronDown, CloudRain, Database, ExternalLink, FileText, Globe2,
  Minus, Newspaper, Search, ShieldCheck, TrendingDown, TrendingUp, Wind, XCircle,
} from "lucide-react";

// Sections of the disease radar page: the disease levels, and every source with what it checked and found.

const LEVEL_STYLE = {
  high: { badge: "bg-rose-100 text-rose-800 ring-rose-200", bar: "bg-rose-500", card: "border-rose-200" },
  medium: { badge: "bg-amber-100 text-amber-800 ring-amber-200", bar: "bg-amber-500", card: "border-amber-200" },
  low: { badge: "bg-slate-100 text-slate-600 ring-slate-200", bar: "bg-slate-300", card: "border-slate-200" },
};

const EVIDENCE_SOURCE = {
  who: { label: "WHO alert", icon: Globe2, tone: "bg-sky-50 text-sky-700" },
  nih: { label: "NIH Pakistan report", icon: FileText, tone: "bg-indigo-50 text-indigo-700" },
  news: { label: "News / health dept.", icon: Newspaper, tone: "bg-violet-50 text-violet-700" },
  weather: { label: "Weather", icon: CloudRain, tone: "bg-cyan-50 text-cyan-700" },
  air: { label: "Air quality", icon: Wind, tone: "bg-orange-50 text-orange-700" },
  local: { label: "MedPilot cases", icon: Database, tone: "bg-emerald-50 text-emerald-700" },
};

const fmtDateTime = (iso) =>
  iso ? new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : null;
const fmtDay = (iso) => (iso ? new Date(`${String(iso).slice(0, 10)}T00:00:00`).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : "");
const diseaseName = (key) => String(key || "").replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export function LevelBadge({ level }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ring-1 ring-inset ${(LEVEL_STYLE[level] || LEVEL_STYLE.low).badge}`}>
      {level}
    </span>
  );
}

function ExtLink({ href, children, className = "" }) {
  if (!href) return <span className={className}>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener" className={`inline-flex items-center gap-1 text-blue-700 hover:underline ${className}`}>
      {children}
      <ExternalLink size={11} className="shrink-0" aria-hidden="true" />
    </a>
  );
}

function SectionTitle({ title, subtitle }) {
  return (
    <div className="mb-3">
      <h2 className="text-base font-bold text-slate-900">{title}</h2>
      {subtitle ? <p className="text-sm text-slate-500">{subtitle}</p> : null}
    </div>
  );
}

function Expander({ label, count, children, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="rounded-xl border border-slate-200">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-slate-50"
      >
        <span>
          {label}
          {count != null ? <span className="ml-1.5 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-600">{count}</span> : null}
        </span>
        <ChevronDown size={14} className={`transition-transform ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      {open ? <div className="border-t border-slate-100 px-3 py-2.5">{children}</div> : null}
    </div>
  );
}

// ---------------------------------------------------------------- summary tiles

export function SummaryTiles({ radar }) {
  const diseases = radar?.diseases || [];
  const flagged = diseases.filter((d) => d.level !== "low");
  const sources = radar?.sources || {};
  const keys = ["who", "claude", "weather", "air", "local"];
  const working = keys.filter((k) => sources[k]?.ok).length;
  const claude = sources.claude;
  const claudeWhen = claude?.ok ? claude.reusedFrom || radar.updatedAt : null;
  const tiles = [
    { label: "Diseases flagged", value: flagged.length, hint: flagged.length ? flagged.map((d) => d.label).join(", ") : "Nothing above normal", icon: AlertTriangle, tone: flagged.length ? "text-amber-600 bg-amber-50" : "text-emerald-600 bg-emerald-50" },
    { label: "Used in diagnosis", value: diseases.filter((d) => d.factor > 1).length, hint: "HIGH x2.0 · MEDIUM x1.5", icon: Activity, tone: "text-blue-600 bg-blue-50" },
    { label: "Sources working", value: radar?.sources ? `${working}/5` : "–", hint: "WHO, Claude search, weather, air, our cases", icon: ShieldCheck, tone: working === 5 ? "text-emerald-600 bg-emerald-50" : "text-slate-600 bg-slate-100" },
    { label: "Last Claude search", value: claudeWhen ? fmtDay(claudeWhen) : "Not yet", hint: claudeWhen ? fmtDateTime(claudeWhen) : "Press Refresh now", icon: Bot, tone: "text-violet-600 bg-violet-50" },
  ];
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-2">
            <span className={`rounded-lg p-1.5 ${t.tone}`}>
              <t.icon size={16} aria-hidden="true" />
            </span>
            <span className="text-xs font-semibold text-slate-500">{t.label}</span>
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{t.value}</p>
          <p className="mt-0.5 truncate text-xs text-slate-500" title={t.hint}>
            {t.hint}
          </p>
        </div>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- disease levels

function EvidenceRow({ s }) {
  const meta = EVIDENCE_SOURCE[s.source] || { label: s.source, icon: Search, tone: "bg-slate-50 text-slate-700" };
  const Icon = meta.icon;
  return (
    <li className="flex gap-3 py-2.5">
      <span className={`mt-0.5 h-fit rounded-lg p-1.5 ${meta.tone}`}>
        <Icon size={14} aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1 text-sm">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="font-semibold text-slate-800">{meta.label}</span>
          {s.level ? <LevelBadge level={s.level} /> : null}
          {s.date ? <span className="text-xs text-slate-400">{s.date}</span> : null}
          {s.site ? <span className="text-xs text-slate-400">{s.site}</span> : null}
        </div>
        {s.text ? <p className="mt-0.5 text-slate-600">{s.text}</p> : null}
        {s.cases != null || s.period ? (
          <p className="text-xs text-slate-500">
            {s.cases != null ? `${s.cases} cases` : ""}
            {s.cases != null && s.period ? " · " : ""}
            {s.period || ""}
          </p>
        ) : null}
        {s.quote ? (
          <blockquote className="mt-1.5 border-l-2 border-slate-300 pl-2 text-xs italic text-slate-600">“{s.quote}”</blockquote>
        ) : null}
        <div className="mt-1 flex flex-wrap items-center gap-3 text-xs">
          {s.quoteVerified === true ? (
            <span className="inline-flex items-center gap-1 font-medium text-emerald-700">
              <CheckCircle2 size={12} aria-hidden="true" /> Quote found in the page
            </span>
          ) : s.quoteVerified === false ? (
            <span className="inline-flex items-center gap-1 font-medium text-amber-700">
              <AlertTriangle size={12} aria-hidden="true" /> Quote not found in the page, level lowered
            </span>
          ) : null}
          {s.url ? <ExtLink href={s.url}>Open source</ExtLink> : null}
        </div>
      </div>
    </li>
  );
}

export function DiseaseLevels({ radar }) {
  const diseases = radar?.diseases || [];
  return (
    <section>
      <SectionTitle title="What is spreading" subtitle="One level per disease, combined from all sources. Low levels are shown but do not change the diagnosis." />
      {diseases.length ? (
        <div className="grid gap-3 lg:grid-cols-2">
          {diseases.map((d) => {
            const style = LEVEL_STYLE[d.level] || LEVEL_STYLE.low;
            return (
              <article key={d.disease} className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${style.card}`}>
                <div className={`h-1 ${style.bar}`} />
                <div className="p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base font-bold text-slate-900">{d.label}</h3>
                      <LevelBadge level={d.level} />
                    </div>
                    <span className={`rounded-lg px-2 py-1 text-xs font-semibold ${d.factor > 1 ? "bg-blue-50 text-blue-700" : "bg-slate-50 text-slate-500"}`}>
                      {d.factor > 1 ? `Diagnosis odds x${d.factor}` : "Shown only, not applied"}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    Based on {d.sources.length} piece{d.sources.length === 1 ? "" : "s"} of evidence
                  </p>
                  <ul className="mt-1 divide-y divide-slate-100">
                    {d.sources.map((s, i) => (
                      <EvidenceRow key={i} s={s} />
                    ))}
                  </ul>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          {radar?.updatedAt ? "No outbreak signals for this city right now. The diagnosis is not adjusted." : "No data yet for this city. Press Refresh now."}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- sources

function StatusPill({ src, notRunText }) {
  if (!src) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-500">No data</span>;
  if (src.ok)
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
        <CheckCircle2 size={11} aria-hidden="true" /> Checked
      </span>
    );
  const notRun = /not run yet|switched off|clinic's city only/i.test(src.error || "");
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${notRun ? "bg-slate-100 text-slate-600" : "bg-rose-50 text-rose-700"}`}>
      {notRun ? null : <XCircle size={11} aria-hidden="true" />}
      {notRun ? notRunText || "Not run" : "Failed"}
    </span>
  );
}

function SourceCard({ icon: Icon, tone, title, kind, src, notRunText, checked, children }) {
  return (
    <article className="flex flex-col rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className={`rounded-xl p-2 ${tone}`}>
            <Icon size={18} aria-hidden="true" />
          </span>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{title}</h3>
            <p className="text-[11px] font-medium uppercase tracking-wide text-slate-400">{kind}</p>
          </div>
        </div>
        <StatusPill src={src} notRunText={notRunText} />
      </div>
      <p className="mt-3 text-xs text-slate-600">
        <span className="font-semibold text-slate-700">What we checked: </span>
        {checked}
      </p>
      {src && !src.ok && src.error ? <p className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600">{src.error}</p> : null}
      <div className="mt-3 space-y-2">{children}</div>
    </article>
  );
}

function Fact({ label, value }) {
  return (
    <div className="rounded-lg bg-slate-50 px-2.5 py-1.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className="text-sm font-semibold text-slate-800">{value}</p>
    </div>
  );
}

function WhoCard({ src }) {
  const alerts = src?.alerts || [];
  return (
    <SourceCard
      icon={Globe2}
      tone="bg-sky-50 text-sky-700"
      title="WHO Disease Outbreak News"
      kind="Official API · free · daily"
      src={src}
      checked="WHO's official outbreak alerts from the last 90 days that name Pakistan (strong) or are global / regional (weak)."
    >
      {src?.ok ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            <Fact label="Matching alerts" value={src.items ?? alerts.length} />
            <Fact label="Naming Pakistan" value={alerts.filter((a) => a.scope === "pakistan").length} />
          </div>
          {alerts.length ? (
            <ul className="space-y-1.5">
              {alerts.map((a, i) => (
                <li key={i} className="rounded-lg border border-slate-100 px-2.5 py-1.5 text-xs">
                  <ExtLink href={a.url} className="font-medium">
                    {a.title}
                  </ExtLink>
                  <p className="text-slate-500">
                    {a.date} · {a.scope === "pakistan" ? "names Pakistan (high)" : "global / regional (low)"} · {diseaseName(a.disease)}
                  </p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-slate-500">No WHO alert in the last 90 days for Pakistan or a matching global outbreak.</p>
          )}
        </>
      ) : null}
      <ExtLink href="https://www.who.int/emergencies/disease-outbreak-news" className="text-xs">
        WHO Disease Outbreak News
      </ExtLink>
    </SourceCard>
  );
}

function ClaudeCard({ src, updatedAt }) {
  const trail = src?.trail;
  const searches = trail?.searches || [];
  const fetched = trail?.fetched || [];
  const results = searches.reduce((n, s) => n + (s.results?.length || 0), 0);
  const ranAt = src?.reusedFrom || updatedAt;
  return (
    <SourceCard
      icon={Bot}
      tone="bg-violet-50 text-violet-700"
      title="NIH Pakistan report and local news"
      kind="Claude web search · paid · on Refresh now"
      src={src}
      notRunText="Not run yet"
      checked="Claude searched trusted sites only (NIH Pakistan, WHO, health departments, major Pakistani news) for this city's weekly NIH surveillance report and outbreak news from the last 3 weeks. Every claim must quote a page Claude really opened."
    >
      {src?.ok ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Fact label="Searches" value={trail ? searches.length : src.searches ?? "–"} />
            <Fact label="Results seen" value={trail ? results : "–"} />
            <Fact label="Pages opened" value={trail ? fetched.length : "–"} />
            <Fact label="Signals kept" value={`${src.items ?? 0}${src.rejected?.length ? ` (${src.rejected.length} rejected)` : ""}`} />
          </div>
          <p className="text-xs text-slate-500">
            Searched {fmtDateTime(ranAt)}
            {src.reusedFrom ? " (reused: Claude runs at most once per city every 12 hours)" : ""}
            {src.model ? ` · model ${src.model}` : ""}
          </p>
          <div className={`rounded-lg px-2.5 py-1.5 text-xs ${src.nihReport ? "bg-indigo-50 text-indigo-800" : "bg-slate-50 text-slate-600"}`}>
            <span className="font-semibold">NIH weekly report: </span>
            {src.nihReport ? (
              <ExtLink href={src.nihReport.url}>
                {src.nihReport.title || "weekly report"}
                {src.nihReport.week ? ` (week ${src.nihReport.week})` : ""}
              </ExtLink>
            ) : (
              "not found or not readable in this search"
            )}
          </div>
          {!trail ? (
            <p className="text-xs text-slate-500">The list of searches and pages is recorded from the next Claude search onwards.</p>
          ) : null}
          {searches.length ? (
            <Expander label="Searches Claude ran" count={searches.length} defaultOpen>
              <ol className="space-y-3">
                {searches.map((s, i) => (
                  <li key={i}>
                    <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                      <Search size={12} aria-hidden="true" />“{s.query || "search"}”
                      <span className="font-normal text-slate-400">· {s.error ? `failed (${s.error})` : `${s.results?.length || 0} results`}</span>
                    </p>
                    {s.results?.length ? (
                      <ul className="mt-1 space-y-1 pl-5">
                        {s.results.map((r, j) => (
                          <li key={j} className="text-xs">
                            <span className="mr-1.5 rounded bg-slate-100 px-1 py-0.5 text-[10px] font-semibold text-slate-600">{r.site}</span>
                            <ExtLink href={r.url}>{r.title || r.url}</ExtLink>
                            {r.age ? <span className="text-slate-400"> · {r.age}</span> : null}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ol>
            </Expander>
          ) : null}
          {fetched.length ? (
            <Expander label="Pages Claude opened and read" count={fetched.length} defaultOpen>
              <ul className="space-y-1.5">
                {fetched.map((f, i) => (
                  <li key={i} className="flex items-start gap-2 text-xs">
                    {f.ok ? <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /> : <XCircle size={13} className="mt-0.5 shrink-0 text-rose-500" aria-hidden="true" />}
                    <span className="min-w-0">
                      {f.pdf ? <span className="mr-1 rounded bg-indigo-50 px-1 py-0.5 text-[10px] font-semibold text-indigo-700">PDF</span> : null}
                      <ExtLink href={f.url} className="break-all">
                        {f.title || f.url}
                      </ExtLink>
                      <span className="text-slate-400"> · {f.site}{f.ok ? "" : ` · could not open (${f.error})`}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Expander>
          ) : null}
          {src.rejected?.length ? (
            <Expander label="Claims rejected by our checks" count={src.rejected.length}>
              <ul className="space-y-1 text-xs text-slate-600">
                {src.rejected.map((r, i) => (
                  <li key={i}>
                    <span className="font-semibold">{diseaseName(r.disease) || "Unknown"}</span>: {r.reason}
                    {r.url ? (
                      <>
                        {" "}
                        · <ExtLink href={r.url}>page</ExtLink>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </Expander>
          ) : null}
        </>
      ) : null}
      {src?.trustedSites?.length ? (
        <Expander label="Trusted sites Claude may use" count={src.trustedSites.length}>
          <div className="flex flex-wrap gap-1.5">
            {src.trustedSites.map((d) => (
              <span key={d} className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                {d}
              </span>
            ))}
          </div>
        </Expander>
      ) : null}
    </SourceCard>
  );
}

function WeatherCard({ src }) {
  const daily = (src?.daily || []).filter((d) => d.date);
  const maxRain = Math.max(1, ...daily.map((d) => d.rainMm || 0));
  return (
    <SourceCard
      icon={CloudRain}
      tone="bg-cyan-50 text-cyan-700"
      title="Weather (Open-Meteo)"
      kind="Weather API · free · daily"
      src={src}
      checked="Rain and mean temperature over the last 14 days. Dengue and malaria mosquitoes breed after rain at 20–33 °C, so this is a risk signal, not case data (at most MEDIUM)."
    >
      {src?.ok ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Fact label="Rain, 14 days" value={`${src.rainMm} mm`} />
            <Fact label="Mean temp." value={`${src.meanTempC} °C`} />
            <Fact label="Mosquito risk" value={<span className="capitalize">{src.risk}</span>} />
          </div>
          {daily.length ? (
            <div>
              <p className="mb-1 text-[11px] font-semibold text-slate-500">Daily rain (mm) and temperature</p>
              <div className="flex h-24 items-end gap-1" role="img" aria-label="Daily rain over the last 14 days">
                {daily.map((d) => (
                  <div key={d.date} className="group relative flex flex-1 flex-col items-center justify-end" title={`${fmtDay(d.date)}: ${d.rainMm ?? "–"} mm, ${d.tempC ?? "–"} °C`}>
                    <div className="w-full rounded-t bg-cyan-400" style={{ height: `${Math.max(2, ((d.rainMm || 0) / maxRain) * 100)}%` }} />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                <span>{fmtDay(daily[0].date)}</span>
                <span>{fmtDay(daily[daily.length - 1].date)}</span>
              </div>
            </div>
          ) : null}
          {src.lat != null ? (
            <p className="text-[11px] text-slate-500">
              Location {src.lat}, {src.lon} · affects dengue and malaria only
            </p>
          ) : null}
        </>
      ) : null}
    </SourceCard>
  );
}

function MiniBars({ values, color = "bg-emerald-400", height = "h-10", label }) {
  const max = Math.max(1, ...values.map((v) => v || 0));
  return (
    <div className={`flex ${height} items-end gap-px`} role="img" aria-label={label}>
      {values.map((v, i) => (
        <div key={i} className={`flex-1 rounded-t-sm ${v ? color : "bg-slate-100"}`} style={{ height: `${Math.max(6, ((v || 0) / max) * 100)}%` }} title={String(v ?? 0)} />
      ))}
    </div>
  );
}

const EARS_INFO = {
  c1: "today vs the 7 days before",
  c2: "today vs days 3-9 before (2-day gap)",
  c3: "sustained rise over the last 3 days",
};

function LocalCard({ src }) {
  const counts = Object.entries(src?.counts || {});
  return (
    <SourceCard
      icon={Database}
      tone="bg-emerald-50 text-emerald-700"
      title="MedPilot's own diagnoses"
      kind="Our database · CDC EARS · free · daily"
      src={src}
      notRunText="Clinic city only"
      checked="Daily counts of each outbreak disease as the top saved diagnosis, tested with the CDC's Early Aberration Reporting System (EARS C1, C2, C3), the method public-health departments use to spot unusual rises. Counts only, no patient details."
    >
      {src?.ok ? (
        counts.length ? (
          <ul className="space-y-2.5">
            {counts.map(([d, c]) => {
              const alarms = c.ears?.alarms || [];
              return (
                <li key={d} className="rounded-lg border border-slate-100 p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800">{diseaseName(d)}</span>
                    <span className="text-slate-500">
                      <span className="font-semibold tabular-nums text-slate-800">{c.recent}</span> in 7 days · usual {c.baselineWeekly}/week
                    </span>
                  </div>
                  {c.daily?.length ? (
                    <div className="mt-1.5">
                      <MiniBars values={c.daily} label={`${diseaseName(d)}: daily cases, last ${c.daily.length} days`} color={alarms.length ? "bg-rose-400" : "bg-emerald-400"} />
                      <div className="flex justify-between text-[10px] text-slate-400">
                        <span>{c.daily.length} days ago</span>
                        <span>today</span>
                      </div>
                    </div>
                  ) : null}
                  {c.ears ? (
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {["c1", "c2", "c3"].map((k) => {
                        const on = alarms.includes(k);
                        return (
                          <span
                            key={k}
                            title={EARS_INFO[k]}
                            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${on ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-500"}`}
                          >
                            {k.toUpperCase()} {Number.isFinite(c.ears[k]) ? c.ears[k].toFixed(1) : "–"}
                            {on ? " · alarm" : ""}
                          </span>
                        );
                      })}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-xs text-slate-500">No saved diagnoses of outbreak diseases in the last 5 weeks.</p>
        )
      ) : null}
      <p className="text-[11px] text-slate-500">
        Alarm when C1 or C2 &gt; 3 or C3 &gt; 2 (in the last 3 days). MEDIUM: one alarm and 3+ cases this week; HIGH: two methods alarming and 5+ cases.
      </p>
    </SourceCard>
  );
}

function AirCard({ src }) {
  const daily = (src?.daily || []).filter((d) => d.date);
  return (
    <SourceCard
      icon={Wind}
      tone="bg-orange-50 text-orange-700"
      title="Air quality (Open-Meteo)"
      kind="Air quality API · free · daily"
      src={src}
      checked="Fine particles (PM2.5) over the last 7 days. Smog is followed by more pneumonia and bronchitis, so heavy pollution raises those two. It is a risk signal, not case data (at most MEDIUM)."
    >
      {src?.ok ? (
        <>
          <div className="grid grid-cols-3 gap-2">
            <Fact label="PM2.5, 7-day mean" value={`${src.pm25Mean} µg/m³`} />
            <Fact label="Worst day" value={src.worstDay ? `${src.worstDay.pm25} µg/m³` : "–"} />
            <Fact label="Respiratory risk" value={<span className="capitalize">{src.risk}</span>} />
          </div>
          {daily.length ? (
            <div>
              <p className="mb-1 text-[11px] font-semibold text-slate-500">Daily PM2.5 (µg/m³)</p>
              <MiniBars values={daily.map((d) => d.pm25)} height="h-16" color={src.risk === "high" ? "bg-rose-400" : src.risk === "medium" ? "bg-amber-400" : "bg-orange-300"} label="Daily PM2.5 over the last 7 days" />
              <div className="mt-1 flex justify-between text-[10px] text-slate-400">
                <span>{fmtDay(daily[0].date)}</span>
                <span>{fmtDay(daily[daily.length - 1].date)}</span>
              </div>
            </div>
          ) : null}
          <p className="text-[11px] text-slate-500">
            {src.pm25Mean > (src.whoGuideline || 15)
              ? `${Math.round(src.pm25Mean / (src.whoGuideline || 15))}x the WHO daily guideline (${src.whoGuideline || 15} µg/m³).`
              : `Within the WHO daily guideline (${src.whoGuideline || 15} µg/m³).`}{" "}
            Bands: 35.5+ unhealthy for sensitive groups (medium), 55.5+ unhealthy (high), US EPA AQI.
          </p>
        </>
      ) : null}
    </SourceCard>
  );
}

export function SourcesChecked({ radar }) {
  const s = radar?.sources || {};
  return (
    <section>
      <SectionTitle title="Sources checked" subtitle="Where every piece of information came from, what was searched and what was found." />
      {radar?.sources ? (
        <div className="grid gap-3 lg:grid-cols-2">
          <ClaudeCard src={s.claude} updatedAt={radar.updatedAt} />
          <WhoCard src={s.who} />
          <LocalCard src={s.local} />
          <WeatherCard src={s.weather} />
          <AirCard src={s.air} />
        </div>
      ) : (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">No sources checked yet for this city.</div>
      )}
    </section>
  );
}

const TREND = {
  rising: { icon: TrendingUp, text: "Rising", tone: "text-rose-700 bg-rose-50" },
  falling: { icon: TrendingDown, text: "Falling", tone: "text-emerald-700 bg-emerald-50" },
  stable: { icon: Minus, text: "Stable", tone: "text-slate-600 bg-slate-100" },
  new: { icon: Minus, text: "New", tone: "text-blue-700 bg-blue-50" },
};
const CELL = { high: "bg-rose-500", medium: "bg-amber-400", low: "bg-slate-300" };

/** The radar day by day: one row per disease, one cell per day coloured by its level, and the 7-day trend. */
export function TrendSection({ history }) {
  if (!history) return null;
  const { timeline = [], diseases = [], daysWithData = 0, days } = history;
  return (
    <section>
      <SectionTitle
        title="Trend over time"
        subtitle={`The radar's level for each disease, day by day over the last ${days} days. The trend compares the last 7 days with the 7 days before.`}
      />
      <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
        {diseases.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] border-separate border-spacing-y-1.5 text-sm">
                <thead>
                  <tr className="text-left text-[10px] uppercase tracking-wide text-slate-400">
                    <th className="w-44 pb-1 font-semibold">Disease</th>
                    <th className="pb-1 font-semibold">Daily level</th>
                    <th className="w-24 pb-1 text-right font-semibold">Trend</th>
                  </tr>
                </thead>
                <tbody>
                  {diseases.map((d) => {
                    const t = TREND[d.trend] || TREND.stable;
                    return (
                      <tr key={d.disease}>
                        <td className="pr-3 align-middle">
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-slate-800">{d.label}</span>
                            {d.current ? <LevelBadge level={d.current} /> : null}
                          </div>
                        </td>
                        <td className="align-middle">
                          <div className="flex gap-0.5" role="img" aria-label={`${d.label}: daily level over ${days} days`}>
                            {timeline.map((day) => {
                              const level = day.levels[d.disease];
                              return (
                                <span
                                  key={day.date}
                                  title={`${fmtDay(day.date)}: ${day.hasData ? level || "no signal" : "no data"}`}
                                  className={`h-6 flex-1 rounded-sm ${!day.hasData ? "bg-slate-50 ring-1 ring-inset ring-slate-100" : level ? CELL[level] : "bg-emerald-100"}`}
                                />
                              );
                            })}
                          </div>
                        </td>
                        <td className="text-right align-middle">
                          <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-semibold ${t.tone}`}>
                            <t.icon size={12} aria-hidden="true" />
                            {t.text}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-3 text-[11px] text-slate-500">
              <span>
                {timeline.length ? `${fmtDay(timeline[0].date)} – ${fmtDay(timeline[timeline.length - 1].date)}` : ""} · {daysWithData} of {days} days have radar data
              </span>
              <span className="flex flex-wrap items-center gap-3">
                {[["bg-rose-500", "High"], ["bg-amber-400", "Medium"], ["bg-slate-300", "Low"], ["bg-emerald-100", "No signal"], ["bg-slate-50 ring-1 ring-inset ring-slate-200", "No data"]].map(([c, l]) => (
                  <span key={l} className="flex items-center gap-1">
                    <span className={`h-3 w-3 rounded-sm ${c}`} aria-hidden="true" />
                    {l}
                  </span>
                ))}
              </span>
            </div>
          </>
        ) : (
          <p className="text-center text-sm text-slate-500">
            {daysWithData ? "No disease has had a signal in this period." : "No history yet: the radar keeps one snapshot a day, so the chart fills in over the coming days."}
          </p>
        )}
      </div>
    </section>
  );
}

export function HowItWorks() {
  const rows = [
    { level: "high", text: "A high signal (e.g. NIH outbreak, WHO alert for Pakistan) confirmed by a second independent source.", effect: "odds x2.0" },
    { level: "medium", text: "Any single high or medium signal (a CDC EARS alarm in our cases, a provincial alert, heavy rain in warm weather, heavy smog).", effect: "odds x1.5" },
    { level: "low", text: "Only weak signals (mentioned but not unusual, a global WHO alert).", effect: "not applied" },
  ];
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <SectionTitle title="How the levels work" />
      <ul className="space-y-2">
        {rows.map((r) => (
          <li key={r.level} className="flex flex-wrap items-center gap-3 text-sm">
            <span className="w-16">
              <LevelBadge level={r.level} />
            </span>
            <span className="flex-1 text-slate-600">{r.text}</span>
            <span className="text-xs font-semibold text-slate-700">{r.effect}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-slate-500">
        Only communicable diseases are raised, by at most x2.5; the patient&apos;s symptoms still decide. The diagnosis uses radar data up to 3 days old. Levels are set by
        our rules, not learned from data. No patient data is sent to any source.
      </p>
    </section>
  );
}
