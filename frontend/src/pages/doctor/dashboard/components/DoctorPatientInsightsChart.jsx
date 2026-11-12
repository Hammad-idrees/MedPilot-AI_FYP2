import { useMemo } from "react";
import {
  BarChart, Bar, Cell, PieChart, Pie,
  XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, Legend,
} from "recharts";

/* ── helpers ─────────────────────────────────── */
function calcAge(dob) {
  if (!dob) return null;
  return Math.floor((Date.now() - new Date(dob).getTime()) / (1000 * 60 * 60 * 24 * 365.25));
}

const AGE_BANDS = [
  { label: "0–17",  min: 0,  max: 17  },
  { label: "18–34", min: 18, max: 34  },
  { label: "35–49", min: 35, max: 49  },
  { label: "50–64", min: 50, max: 64  },
  { label: "65+",   min: 65, max: 999 },
];

const BAR_COLORS = ["#818cf8", "#6366f1", "#4f46e5", "#4338ca", "#3730a3"];

const GENDER_COLORS = {
  Male:    "#2563eb",
  Female:  "#ec4899",
  Other:   "#8b5cf6",
  Unknown: "#94a3b8",
};

/* ── Custom bar tooltip ──────────────────────── */
function BarTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-xl border border-indigo-100 bg-white px-4 py-2.5 shadow-lg">
      <p className="text-xs font-bold text-slate-500">{label} yrs</p>
      <p className="mt-0.5 text-lg font-extrabold text-indigo-600">
        {payload[0].value}
        <span className="ml-1 text-xs font-semibold text-slate-500">
          patient{payload[0].value !== 1 ? "s" : ""}
        </span>
      </p>
    </div>
  );
}

/* ── Custom pie tooltip ──────────────────────── */
function PieTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  const { name, value } = payload[0];
  return (
    <div className="rounded-xl border border-slate-100 bg-white px-4 py-2.5 shadow-lg">
      <p className="text-xs font-bold text-slate-500">{name}</p>
      <p className="mt-0.5 text-lg font-extrabold" style={{ color: GENDER_COLORS[name] ?? "#64748b" }}>
        {value}
        <span className="ml-1 text-xs font-semibold text-slate-500">
          patient{value !== 1 ? "s" : ""}
        </span>
      </p>
    </div>
  );
}

/* ── Skeleton placeholder ────────────────────── */
function ChartSkeleton() {
  return (
    <div className="flex h-44 animate-pulse items-end gap-2 px-4">
      {[55, 80, 65, 90, 40].map((h, i) => (
        <div key={i} className="flex-1 rounded-t-lg bg-slate-100" style={{ height: `${h}%` }} />
      ))}
    </div>
  );
}

/* ── Main component ──────────────────────────── */
export function DoctorPatientInsightsChart({ patients = [], isLoading = false }) {

  /* Age group distribution */
  const ageData = useMemo(() => {
    return AGE_BANDS.map((band) => ({
      label: band.label,
      count: patients.filter((p) => {
        const age = calcAge(p.dateOfBirth);
        return age !== null && age >= band.min && age <= band.max;
      }).length,
    }));
  }, [patients]);

  /* Gender distribution */
  const genderData = useMemo(() => {
    const counts = {};
    patients.forEach((p) => {
      const g = p.gender
        ? p.gender.charAt(0).toUpperCase() + p.gender.slice(1).toLowerCase()
        : "Unknown";
      counts[g] = (counts[g] || 0) + 1;
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [patients]);

  const hasPatients = patients.length > 0;

  return (
    <section className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_300px]">

      {/* ── Age distribution bar chart ── */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-gradient-to-r from-indigo-50 to-white px-5 py-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-widest text-indigo-700">
                Demographics
              </p>
              <h3 className="text-sm font-extrabold text-slate-800">Age Group Distribution</h3>
            </div>
            <span className="rounded-xl bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-600 ring-1 ring-indigo-200">
              {patients.length} patients
            </span>
          </div>
          <p className="mt-0.5 text-xs text-slate-500">
            Breakdown of assigned patients across age bands.
          </p>
        </div>

        <div className="p-5">
          {isLoading ? (
            <ChartSkeleton />
          ) : !hasPatients ? (
            <div className="flex h-44 items-center justify-center text-sm text-slate-500">
              No patient data yet.
            </div>
          ) : (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={ageData} barCategoryGap="35%" margin={{ top: 4, right: 8, left: -18, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f1f5f9" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: "#64748b", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: "#64748b", fontSize: 11 }}
                    tickLine={false}
                    axisLine={false}
                    width={28}
                  />
                  <Tooltip content={<BarTooltip />} cursor={{ fill: "#f1f5f9", radius: 8 }} />
                  <Bar dataKey="count" radius={[8, 8, 0, 0]} name="Patients">
                    {ageData.map((_, i) => (
                      <Cell key={i} fill={BAR_COLORS[i % BAR_COLORS.length]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Age band legend */}
          {!isLoading && hasPatients && (
            <div className="mt-3 flex flex-wrap gap-2">
              {ageData.map((d, i) => (
                <div key={d.label} className="flex items-center gap-1.5 rounded-lg bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                  <span
                    className="inline-block h-2 w-2 rounded-full"
                    style={{ backgroundColor: BAR_COLORS[i % BAR_COLORS.length] }}
                  />
                  {d.label}
                  <span className="font-bold text-slate-800">{d.count}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Gender donut chart ── */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="border-b border-slate-100 bg-gradient-to-r from-blue-50 to-white px-5 py-4">
          <p className="text-[10px] font-bold uppercase tracking-widest text-blue-700">
            Demographics
          </p>
          <h3 className="text-sm font-extrabold text-slate-800">Gender Split</h3>
          <p className="mt-0.5 text-xs text-slate-500">Distribution by gender.</p>
        </div>

        <div className="flex flex-col items-center p-5">
          {isLoading ? (
            <div className="flex h-44 w-44 animate-pulse items-center justify-center rounded-full bg-slate-100" />
          ) : !hasPatients ? (
            <div className="flex h-44 items-center justify-center text-sm text-slate-500">
              No patient data yet.
            </div>
          ) : (
            <>
              <div className="h-44 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={genderData}
                      dataKey="value"
                      nameKey="name"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={4}
                      strokeWidth={0}
                    >
                      {genderData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={GENDER_COLORS[entry.name] ?? "#94a3b8"}
                        />
                      ))}
                    </Pie>
                    <Tooltip content={<PieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
              </div>

              {/* Legend */}
              <div className="mt-2 w-full space-y-2">
                {genderData.map((entry) => {
                  const pct = patients.length
                    ? Math.round((entry.value / patients.length) * 100)
                    : 0;
                  return (
                    <div key={entry.name} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="inline-block h-3 w-3 rounded-full"
                          style={{ backgroundColor: GENDER_COLORS[entry.name] ?? "#94a3b8" }}
                        />
                        <span className="text-xs font-semibold text-slate-700">{entry.name}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full transition-all duration-700"
                            style={{
                              width: `${pct}%`,
                              backgroundColor: GENDER_COLORS[entry.name] ?? "#94a3b8",
                            }}
                          />
                        </div>
                        <span className="w-6 text-right text-xs font-bold text-slate-800">
                          {entry.value}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
