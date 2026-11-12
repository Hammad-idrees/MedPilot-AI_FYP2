import { useMemo } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";

const COLORS = {
  assigned:   { fill: "#2563eb", light: "bg-blue-100",   text: "text-blue-700",   label: "bg-blue-50 ring-blue-100"   },
  unassigned: { fill: "#f59e0b", light: "bg-amber-100",  text: "text-amber-700",  label: "bg-amber-50 ring-amber-100"  },
};

function CustomTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const { name, value, payload: p } = payload[0];
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 shadow-lg">
      <p className="text-xs font-bold text-slate-500">{name}</p>
      <p className="mt-0.5 text-lg font-extrabold" style={{ color: p.fill }}>
        {value}
        <span className="ml-1 text-xs font-semibold text-slate-500">patient{value !== 1 ? "s" : ""}</span>
      </p>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col items-center gap-4 py-6">
      <div className="h-36 w-36 animate-pulse rounded-full bg-slate-100" />
      <div className="flex gap-6">
        <div className="h-4 w-20 animate-pulse rounded-lg bg-slate-100" />
        <div className="h-4 w-20 animate-pulse rounded-lg bg-slate-100" />
      </div>
    </div>
  );
}

export function AssignmentStatusDonut({ patients, isLoading }) {
  const { chartData, assigned, unassigned, assignedPct } = useMemo(() => {
    const total      = patients?.length || 0;
    const assigned   = patients?.filter((p) => p.assignedDoctorId != null).length ?? 0;
    const unassigned = total - assigned;
    const assignedPct = total > 0 ? Math.round((assigned / total) * 100) : 0;
    const chartData = [
      { name: "Assigned",   value: assigned,   fill: COLORS.assigned.fill   },
      { name: "Unassigned", value: unassigned,  fill: COLORS.unassigned.fill },
    ];
    return { chartData, assigned, unassigned, assignedPct };
  }, [patients]);

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
      {/* Header */}
      <div className="flex items-center gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-linear-to-br from-blue-600 to-indigo-500 shadow-sm shadow-blue-200">
          <svg className="h-4 w-4 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
              d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-blue-600">Assignment</p>
          <h2 className="text-sm font-extrabold text-slate-900">Assignment Status</h2>
        </div>
      </div>

      <div className="px-5 py-4">
        {isLoading ? (
          <Skeleton />
        ) : (
          <>
            {/* Donut + center label */}
            <div className="relative" style={{ height: 176 }}>
              <ResponsiveContainer width="100%" height={176}>
                <PieChart>
                  <defs>
                    <filter id="donutShadow">
                      <feDropShadow dx="0" dy="2" stdDeviation="3" floodOpacity="0.12" />
                    </filter>
                  </defs>
                  <Pie
                    data={chartData}
                    cx="50%" cy="50%"
                    innerRadius={54} outerRadius={76}
                    paddingAngle={3}
                    dataKey="value"
                    startAngle={90} endAngle={-270}
                    strokeWidth={0}
                  >
                    {chartData.map((entry, i) => (
                      <Cell key={i} fill={entry.fill} filter="url(#donutShadow)" />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} />
                </PieChart>
              </ResponsiveContainer>

              {/* Centre label */}
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-3xl font-extrabold leading-none text-slate-900">{assignedPct}%</span>
                <span className="mt-0.5 text-[11px] font-semibold text-slate-500">assigned</span>
              </div>
            </div>

            {/* Stat row */}
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div className="flex items-center gap-2.5 rounded-xl border border-blue-100 bg-blue-50 px-3 py-2.5">
                <span className="h-3 w-3 shrink-0 rounded-full bg-blue-600" />
                <div>
                  <div className="text-lg font-extrabold leading-none text-blue-700">{assigned}</div>
                  <div className="text-[10px] font-semibold text-blue-700">Assigned</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl border border-amber-100 bg-amber-50 px-3 py-2.5">
                <span className="h-3 w-3 shrink-0 rounded-full bg-amber-400" />
                <div>
                  <div className="text-lg font-extrabold leading-none text-amber-700">{unassigned}</div>
                  <div className="text-[10px] font-semibold text-amber-700">Unassigned</div>
                </div>
              </div>
            </div>

            {/* Alert banner */}
            {unassigned > 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2">
                <svg className="h-4 w-4 shrink-0 text-amber-700" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
                </svg>
                <p className="text-[11px] font-semibold text-amber-700">
                  {unassigned} patient{unassigned > 1 ? "s" : ""} need{unassigned === 1 ? "s" : ""} a doctor
                </p>
              </div>
            )}

            {unassigned === 0 && assigned > 0 && (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2">
                <svg className="h-4 w-4 shrink-0 text-emerald-500" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
                </svg>
                <p className="text-[11px] font-semibold text-emerald-700">All patients are assigned</p>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
