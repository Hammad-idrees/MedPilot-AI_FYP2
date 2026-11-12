import { useMemo } from "react";

export function ResultsSummary({ rows }) {
  const stats = useMemo(() => {
    const total = rows.length;
    const high = rows.filter((r) => r.status === "high").length;
    const low = rows.filter((r) => r.status === "low").length;
    const normal = rows.filter((r) => r.status === "normal").length;
    return { total, high, low, normal };
  }, [rows]);

  const abnormalRows = useMemo(() => rows.filter((r) => r.status === "high" || r.status === "low"), [rows]);

  if (!rows.length) return null;

  const tiles = [
    { label: "Total Tests", value: stats.total, color: "text-slate-900", bg: "bg-slate-50", border: "border-slate-200" },
    { label: "Normal",      value: stats.normal, color: "text-emerald-700", bg: "bg-emerald-50", border: "border-emerald-100" },
    { label: "High",        value: stats.high,   color: "text-red-700",     bg: "bg-red-50",     border: "border-red-100" },
    { label: "Low",         value: stats.low,    color: "text-amber-700",   bg: "bg-amber-50",   border: "border-amber-100" },
  ];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="border-b border-slate-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Results Summary</h2>
      </div>
      <div className="p-4 space-y-4">
        <div className="grid grid-cols-4 gap-3">
          {tiles.map((t) => (
            <div key={t.label} className={`rounded-xl border ${t.border} ${t.bg} px-3 py-3 text-center`}>
              <div className={`text-2xl font-extrabold ${t.color}`}>{t.value}</div>
              <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{t.label}</div>
            </div>
          ))}
        </div>

        {abnormalRows.length > 0 && (
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">Flagged Values</p>
            <div className="space-y-1.5">
              {abnormalRows.map((r, i) => (
                <div key={i} className={`flex items-center justify-between rounded-lg border px-3 py-2 ${r.status === "high" ? "border-red-100 bg-red-50/60" : "border-amber-100 bg-amber-50/60"}`}>
                  <span className="text-sm font-semibold text-slate-800">{r.testName}</span>
                  <span className={`text-sm font-bold ${r.status === "high" ? "text-red-700" : "text-amber-700"}`}>
                    {r.value} {r.unit}
                    <span className="ml-1.5 text-[10px] font-normal text-slate-500">
                      (ref: {r.referenceRange || "—"})
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
