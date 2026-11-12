import { useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell, LabelList,
} from "recharts";

const GRADIENTS = [
  { id: "wl0", a: "#2563eb", b: "#3b82f6" },
  { id: "wl1", a: "#6366f1", b: "#818cf8" },
  { id: "wl2", a: "#8b5cf6", b: "#a78bfa" },
  { id: "wl3", a: "#0ea5e9", b: "#38bdf8" },
  { id: "wl4", a: "#14b8a6", b: "#2dd4bf" },
  { id: "wl5", a: "#06b6d4", b: "#22d3ee" },
  { id: "wl6", a: "#3b82f6", b: "#60a5fa" },
];

const RANK_STYLES = [
  "bg-amber-50 border-amber-200 text-amber-700",
  "bg-slate-50 border-slate-200 text-slate-600",
  "bg-orange-50 border-orange-200 text-orange-600",
];
const RANK_LABELS = ["1st", "2nd", "3rd"];

function buildWorkload(patients) {
  const map = new Map();
  for (const p of patients) {
    if (!p.assignedDoctorId) continue;
    const name = p.assignedDoctor?.fullName
      ? p.assignedDoctor.fullName.replace(/^Dr\.?\s*/i, "").split(" ")[0]
      : `#${p.assignedDoctorId}`;
    map.set(name, (map.get(name) || 0) + 1);
  }
  return Array.from(map.entries())
    .map(([name, count]) => ({ name, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 7);
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const val = payload[0].value;
  return (
    <div className="rounded-xl border border-indigo-100 bg-white px-4 py-2.5 shadow-lg">
      <p className="text-xs font-bold text-slate-500">Dr. {label}</p>
      <p className="mt-0.5 text-lg font-extrabold text-indigo-600">
        {val}
        <span className="ml-1 text-xs font-semibold text-slate-500">
          patient{val !== 1 ? "s" : ""}
        </span>
      </p>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-3 py-3">
      {[90, 70, 55, 35].map((w, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="h-3 w-14 animate-pulse rounded-lg bg-slate-100" />
          <div className="h-8 animate-pulse rounded-lg bg-slate-100" style={{ width: `${w}%` }} />
        </div>
      ))}
    </div>
  );
}

export function DoctorWorkloadBar({ patients, isLoading }) {
  const data  = useMemo(() => buildWorkload(patients || []), [patients]);
  const total = useMemo(() => data.reduce((s, d) => s + d.count, 0), [data]);
  const avg   = data.length > 0 ? (total / data.length).toFixed(1) : 0;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-indigo-600 to-violet-500 shadow-sm shadow-indigo-200">
            <svg className="h-4 w-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-600">Workload</p>
            <h2 className="text-sm font-extrabold text-slate-900">Doctor Workload</h2>
          </div>
        </div>

        {data.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <div className="flex flex-col items-center rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-1.5">
              <span className="text-base font-extrabold leading-none text-indigo-700">{total}</span>
              <span className="text-[10px] font-medium text-indigo-700">assigned</span>
            </div>
            <div className="flex flex-col items-center rounded-xl border border-violet-100 bg-violet-50 px-3 py-1.5">
              <span className="text-base font-extrabold leading-none text-violet-700">{avg}</span>
              <span className="text-[10px] font-medium text-violet-700">avg / doc</span>
            </div>
          </div>
        )}
      </div>

      <div className="px-5 pb-5 pt-4">
        {isLoading ? (
          <Skeleton />
        ) : data.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8">
            <svg className="h-10 w-10 text-slate-200" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}
                d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2" />
            </svg>
            <p className="text-sm font-semibold text-slate-500">No patients assigned yet</p>
          </div>
        ) : (
          <>
            {/* Top-3 rank pills */}
            {data.length >= 1 && (
              <div className="mb-4 flex flex-wrap gap-2">
                {data.slice(0, 3).map((d, i) => (
                  <div key={d.name}
                    className={`flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-bold ${RANK_STYLES[i]}`}>
                    <span className="text-[10px] font-extrabold">{RANK_LABELS[i]}</span>
                    Dr. {d.name}
                    <span className="ml-0.5 font-extrabold">{d.count}</span>
                  </div>
                ))}
              </div>
            )}

            {/* Gradient defs */}
            <svg style={{ position: "absolute", width: 0, height: 0 }}>
              <defs>
                {GRADIENTS.map((g) => (
                  <linearGradient key={g.id} id={g.id} x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor={g.a} />
                    <stop offset="100%" stopColor={g.b} stopOpacity={0.8} />
                  </linearGradient>
                ))}
              </defs>
            </svg>

            <ResponsiveContainer width="100%" height={data.length * 48 + 16}>
              <BarChart
                data={data}
                layout="vertical"
                barCategoryGap="20%"
                margin={{ top: 0, right: 44, left: 4, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" horizontal={false} />
                <XAxis type="number" allowDecimals={false}
                  tick={{ fontSize: 10, fill: "#cbd5e1" }} axisLine={false} tickLine={false} />
                <YAxis type="category" dataKey="name" width={68}
                  tick={{ fontSize: 11, fill: "#64748b", fontWeight: 700 }}
                  axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "#f8fafc", radius: 6 }} />
                <Bar dataKey="count" radius={[0, 8, 8, 0]} maxBarSize={32}>
                  <LabelList
                    dataKey="count"
                    position="right"
                    style={{ fontSize: 11, fontWeight: 800, fill: "#64748b" }}
                  />
                  {data.map((_, i) => (
                    <Cell key={i} fill={`url(#${GRADIENTS[i % GRADIENTS.length].id})`} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </>
        )}
      </div>
    </div>
  );
}
