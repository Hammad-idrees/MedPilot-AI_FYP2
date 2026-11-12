import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useDailyRegistrations } from "../hooks/useDailyRegistrations";

/* ── helpers ─────────────────────────────────────────────────────────────── */
function fmt(dateStr) {
  const d = new Date(dateStr + "T00:00:00Z");
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", timeZone: "UTC" });
}

function computeSummary(data) {
  if (!data.length) return { total: 0, peak: null, avg: 0 };
  const total = data.reduce((s, r) => s + r.count, 0);
  const peak  = data.reduce((best, r) => (r.count > best.count ? r : best), data[0]);
  const avg   = (total / data.length).toFixed(1);
  return { total, peak, avg };
}

/* ── Custom tooltip ──────────────────────────────────────────────────────── */
function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const count = payload[0]?.value ?? 0;
  return (
    <div className="rounded-xl border border-blue-100 bg-white px-4 py-2.5 shadow-lg">
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-extrabold text-blue-600">
        {count}
        <span className="ml-1 text-xs font-semibold text-slate-500">
          patient{count !== 1 ? "s" : ""}
        </span>
      </p>
    </div>
  );
}

/* ── Skeleton ────────────────────────────────────────────────────────────── */
function Skeleton() {
  return (
    <div className="flex h-64 items-end gap-1.5 px-2">
      {Array.from({ length: 20 }, (_, i) => (
        <div
          key={i}
          className="flex-1 animate-pulse rounded-t-md bg-slate-100"
          style={{ height: `${20 + ((i * 17 + 7) % 60)}%` }}
        />
      ))}
    </div>
  );
}

/* ── Main component ──────────────────────────────────────────────────────── */
export function PatientRegistrationsChart() {
  const { data, loading, error, reload } = useDailyRegistrations();

  const chartData = data.map((r) => ({ ...r, label: fmt(r.date) }));
  const { total, peak, avg } = computeSummary(data);

  // Colour bars: highlight the peak bar in a deeper indigo
  const maxCount = peak?.count ?? 0;

  return (
    <div className="rounded-2xl border border-blue-100 bg-white p-5 shadow-sm">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-blue-500 shadow-sm shadow-indigo-200">
              <svg className="h-4 w-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
              </svg>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Patient Registrations</p>
              <h3 className="text-sm font-extrabold text-slate-900">Daily New Patients</h3>
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-500">Last 90 days — actual registrations per day</p>
        </div>

        <button
          type="button"
          onClick={reload}
          disabled={loading}
          className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
        >
          <svg className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
          Refresh
        </button>
      </div>

      {/* Summary pills */}
      {!loading && !error && data.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-3">
          <div className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2">
            <span className="text-lg font-extrabold text-indigo-700">{total}</span>
            <span className="text-xs text-indigo-600 font-medium">total (90 days)</span>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2">
            <span className="text-lg font-extrabold text-blue-700">{avg}</span>
            <span className="text-xs text-blue-600 font-medium">avg / day</span>
          </div>
          {peak && (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50 px-3 py-2">
              <span className="text-lg font-extrabold text-emerald-700">{peak.count}</span>
              <span className="text-xs text-emerald-700 font-medium">peak · {fmt(peak.date)}</span>
            </div>
          )}
        </div>
      )}

      {/* Chart */}
      <div className="mt-5">
        {loading ? (
          <Skeleton />
        ) : error ? (
          <div className="flex h-40 items-center justify-center rounded-xl border border-red-100 bg-red-50">
            <p className="text-sm text-red-600">{error}</p>
          </div>
        ) : data.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200">
            <svg className="h-8 w-8 text-slate-300" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 01-2 2h-2a2 2 0 01-2-2z" />
            </svg>
            <p className="text-sm font-semibold text-slate-500">No registrations in the last 90 days</p>
          </div>
        ) : (
          <div className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} barCategoryGap="30%">
                <defs>
                  <linearGradient id="regBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f46e5" stopOpacity={1} />
                    <stop offset="100%" stopColor="#2563eb" stopOpacity={0.85} />
                  </linearGradient>
                  <linearGradient id="regBarPeak" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#7c3aed" stopOpacity={1} />
                    <stop offset="100%" stopColor="#4f46e5" stopOpacity={0.9} />
                  </linearGradient>
                </defs>

                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                <XAxis
                  dataKey="label"
                  stroke="#94a3b8"
                  fontSize={11}
                  tick={{ fill: "#64748b" }}
                  interval={Math.floor(chartData.length / 10)}
                  tickLine={false}
                  axisLine={false}
                />
                <YAxis
                  stroke="#94a3b8"
                  fontSize={11}
                  tick={{ fill: "#64748b" }}
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                  width={28}
                />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "#f1f5f9", rx: 6 }} />

                <Bar dataKey="count" radius={[6, 6, 0, 0]} name="Patients">
                  {chartData.map((entry) => (
                    <Cell
                      key={entry.date}
                      fill={entry.count === maxCount ? "url(#regBarPeak)" : "url(#regBarGrad)"}
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>

      {/* Peak highlight note */}
      {!loading && !error && peak && (
        <p className="mt-3 text-[11px] text-slate-500">
          <span className="font-semibold text-violet-600">{peak.count} registration{peak.count !== 1 ? "s" : ""}</span>
          {" "}on <span className="font-semibold text-slate-600">{fmt(peak.date)}</span> — highest single day in view.
          Peak bars shown in <span className="font-semibold text-violet-600">purple</span>.
        </p>
      )}
    </div>
  );
}
