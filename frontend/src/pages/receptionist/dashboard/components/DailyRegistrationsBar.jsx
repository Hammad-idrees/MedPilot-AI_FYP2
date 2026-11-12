import { useMemo } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell,
} from "recharts";

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function buildLast7Days(patients) {
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() - (6 - i));
    return { day: DAY_LABELS[d.getDay()], dateStr: d.toDateString(), count: 0, isToday: i === 6 };
  });
  for (const p of patients) {
    const slot = days.find((d) => d.dateStr === new Date(p.createdAt).toDateString());
    if (slot) slot.count++;
  }
  return days;
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  const val = payload[0].value;
  return (
    <div className="rounded-xl border border-blue-100 bg-white px-4 py-2.5 shadow-lg">
      <p className="text-xs font-bold text-slate-500">{label}</p>
      <p className="mt-0.5 text-lg font-extrabold text-blue-600">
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
    <div className="flex h-40 animate-pulse items-end gap-2 px-2 pt-4">
      {[40, 65, 30, 80, 55, 70, 45].map((h, i) => (
        <div key={i} className="flex-1 rounded-t-lg bg-slate-100" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

export function DailyRegistrationsBar({ patients, isLoading }) {
  const data   = useMemo(() => buildLast7Days(patients || []), [patients]);
  const total  = useMemo(() => data.reduce((s, d) => s + d.count, 0), [data]);
  const today  = data[6]?.count ?? 0;
  const peak   = useMemo(() => data.reduce((m, d) => (d.count > m.count ? d : m), data[0]), [data]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-blue-600 to-indigo-500 shadow-sm shadow-blue-200">
            <svg className="h-4 w-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z" />
            </svg>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Registrations</p>
            <h2 className="text-sm font-extrabold text-slate-900">Daily New Patients</h2>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex flex-col items-center rounded-xl border border-blue-100 bg-blue-50 px-3 py-1.5">
            <span className="text-base font-extrabold leading-none text-blue-700">{total}</span>
            <span className="text-[10px] font-medium text-blue-700">this week</span>
          </div>
          <div className="flex flex-col items-center rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-1.5">
            <span className="text-base font-extrabold leading-none text-indigo-700">{today}</span>
            <span className="text-[10px] font-medium text-indigo-700">today</span>
          </div>
        </div>
      </div>

      {/* Chart */}
      <div className="px-4 pb-4 pt-4">
        {isLoading ? (
          <Skeleton />
        ) : (
          <>
            <defs>
              <linearGradient id="regGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#2563eb" />
                <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.7} />
              </linearGradient>
            </defs>
            <ResponsiveContainer width="100%" height={170}>
              <BarChart data={data} barCategoryGap="28%" margin={{ top: 4, right: 4, left: -24, bottom: 0 }}>
                <defs>
                  <linearGradient id="regGradNormal" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#93c5fd" />
                    <stop offset="100%" stopColor="#bfdbfe" stopOpacity={0.8} />
                  </linearGradient>
                  <linearGradient id="regGradToday" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2563eb" />
                    <stop offset="100%" stopColor="#3b82f6" stopOpacity={0.85} />
                  </linearGradient>
                  <linearGradient id="regGradPeak" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#4f46e5" />
                    <stop offset="100%" stopColor="#6366f1" stopOpacity={0.85} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: "#94a3b8", fontWeight: 600 }}
                  axisLine={false} tickLine={false} />
                <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: "#cbd5e1" }}
                  axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip />} cursor={{ fill: "#f8fafc", radius: 6 }} />
                <Bar dataKey="count" radius={[7, 7, 0, 0]} maxBarSize={44}>
                  {data.map((entry, i) => (
                    <Cell
                      key={i}
                      fill={
                        entry.isToday
                          ? "url(#regGradToday)"
                          : entry.day === peak.day && peak.count > 0 && !entry.isToday
                          ? "url(#regGradPeak)"
                          : "url(#regGradNormal)"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
            {/* Legend */}
            <div className="mt-2 flex flex-wrap items-center gap-4 px-1">
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-600" />
                <span className="text-[10px] font-semibold text-slate-500">Today</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-indigo-500" />
                <span className="text-[10px] font-semibold text-slate-500">Peak day</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-blue-200" />
                <span className="text-[10px] font-semibold text-slate-500">Other days</span>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
